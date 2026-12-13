#!/usr/bin/env python3
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

IMAGE_FILE_MACHINE_I386 = 0x014C
IMAGE_NT_OPTIONAL_HDR32_MAGIC = 0x010B
IMAGE_SCN_MEM_EXECUTE = 0x20000000
IMAGE_DIRECTORY_ENTRY_BASERELOC = 5
IMAGE_REL_BASED_ABSOLUTE = 0
IMAGE_REL_BASED_DIR64 = 10

DISASM_RE = re.compile(r'^\s*([0-9a-fA-F]+):\s+((?:[0-9a-fA-F]{2}\s+)+)(nopl|nopw|nop)(?:\s|$)')


def find_objdump(explicit: str | None) -> str:
    if explicit:
        resolved = shutil.which(explicit) or (explicit if Path(explicit).is_file() else None)
        if not resolved:
            sys.exit(f'objdump not found: {explicit}')
        return resolved
    for candidate in ('llvm-objdump', 'i686-w64-mingw32-objdump', 'objdump'):
        resolved = shutil.which(candidate)
        if resolved:
            return resolved
    sys.exit('no objdump found (tried llvm-objdump, i686-w64-mingw32-objdump, objdump)')


def collect_dlls(paths: list[str]) -> list[Path]:
    dlls: list[Path] = []
    seen: set[Path] = set()
    for raw in paths:
        p = Path(raw)
        if p.is_dir():
            items = sorted(c for c in p.iterdir() if c.is_file() and c.suffix.lower() == '.dll')
        elif p.is_file():
            items = [p]
        else:
            sys.exit(f'path not found: {raw}')
        for item in items:
            resolved = item.resolve()
            if resolved not in seen:
                seen.add(resolved)
                dlls.append(item)
    return dlls


def parse_pe32(data: bytes) -> dict | None:
    if len(data) < 0x40 or data[:2] != b'MZ':
        return None
    e_lfanew = struct.unpack_from('<I', data, 0x3C)[0]
    if e_lfanew + 24 > len(data) or data[e_lfanew:e_lfanew + 4] != b'PE\x00\x00':
        return None
    coff_off = e_lfanew + 4
    machine, num_sections, _, _, _, opt_size, _ = struct.unpack_from('<HHIIIHH', data, coff_off)
    if machine != IMAGE_FILE_MACHINE_I386:
        return None
    opt_off = coff_off + 20
    if opt_off + 96 > len(data):
        return None
    magic = struct.unpack_from('<H', data, opt_off)[0]
    if magic != IMAGE_NT_OPTIONAL_HDR32_MAGIC:
        return None
    image_base = struct.unpack_from('<I', data, opt_off + 28)[0]
    checksum_off = opt_off + 64
    checksum = struct.unpack_from('<I', data, checksum_off)[0]
    num_rva_sizes = struct.unpack_from('<I', data, opt_off + 92)[0]
    export_dir_off = opt_off + 96 if num_rva_sizes > 0 and opt_off + 104 <= len(data) else None
    reloc_rva, reloc_size = (0, 0)
    if num_rva_sizes > IMAGE_DIRECTORY_ENTRY_BASERELOC and opt_off + 96 + 6 * 8 <= len(data):
        reloc_rva, reloc_size = struct.unpack_from(
            '<II', data, opt_off + 96 + IMAGE_DIRECTORY_ENTRY_BASERELOC * 8
        )
    sec_off = opt_off + opt_size
    sections = []
    for i in range(num_sections):
        entry_off = sec_off + i * 40
        if entry_off + 40 > len(data):
            raise ValueError('truncated PE section table')
        vsize, vaddr, raw_size, raw_ptr, chars = struct.unpack_from('<IIII12xI', data, entry_off + 8)
        sections.append((vsize, vaddr, raw_size, raw_ptr, chars))
    return {
        'image_base': image_base,
        'checksum_off': checksum_off,
        'checksum': checksum,
        'export_dir_off': export_dir_off,
        'reloc_rva': reloc_rva,
        'reloc_size': reloc_size,
        'sections': sections,
    }


def rva_to_offset(sections: list[tuple], rva: int, length: int = 1, exec_only: bool = False) -> int | None:
    for vsize, vaddr, raw_size, raw_ptr, chars in sections:
        if exec_only and not (chars & IMAGE_SCN_MEM_EXECUTE):
            continue
        limit = min(vsize, raw_size) if vsize else raw_size
        if vaddr <= rva and (rva - vaddr) + length <= limit:
            return raw_ptr + (rva - vaddr)
    return None


def collect_reloc_rvas(data: bytes, sections: list[tuple], reloc_rva: int, reloc_size: int) -> set[int]:
    relocs: set[int] = set()
    if reloc_rva == 0 or reloc_size == 0:
        return relocs
    reloc_off = rva_to_offset(sections, reloc_rva, 1)
    if reloc_off is None:
        raise ValueError(f'invalid .reloc RVA: 0x{reloc_rva:x}')
    reloc_end = min(reloc_off + reloc_size, len(data))
    pos = reloc_off
    while pos + 8 <= reloc_end:
        page_rva, block_size = struct.unpack_from('<II', data, pos)
        if block_size < 8:
            break
        block_end = min(pos + block_size, reloc_end)
        for entry_off in range(pos + 8, block_end - 1, 2):
            entry = struct.unpack_from('<H', data, entry_off)[0]
            rtype = entry >> 12
            if rtype == IMAGE_REL_BASED_ABSOLUTE:
                continue
            width = 8 if rtype == IMAGE_REL_BASED_DIR64 else 4
            base = page_rva + (entry & 0x0FFF)
            relocs.update(range(base, base + width))
        pos += block_size
    return relocs


def compute_pe_checksum(data: bytes, checksum_off: int) -> int:
    buf = bytearray(data)
    struct.pack_into('<I', buf, checksum_off, 0)
    if len(buf) % 2:
        buf.append(0)
    total = 0
    for (word,) in struct.iter_unpack('<H', buf):
        total += word
        total = (total & 0xFFFF) + (total >> 16)
    total = (total & 0xFFFF) + (total >> 16)
    return total + len(data)


def disassemble(path: Path, objdump: str, data: bytes, export_dir_off: int | None) -> str:
    proc = subprocess.run(
        [objdump, '-d', str(path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if proc.returncode == 0:
        return proc.stdout
    if export_dir_off is not None and 'export ordinal table' in proc.stderr:
        patched = bytearray(data)
        struct.pack_into('<II', patched, export_dir_off, 0, 0)
        with tempfile.NamedTemporaryFile(suffix='.dll') as tmp:
            tmp.write(patched)
            tmp.flush()
            retry = subprocess.run(
                [objdump, '-d', tmp.name],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            if retry.returncode == 0:
                return retry.stdout
            raise RuntimeError(f'{path}: {retry.stderr.strip()}')
    raise RuntimeError(f'{path}: {proc.stderr.strip()}')


def find_nop_matches(path: Path, objdump: str, data: bytes, export_dir_off: int | None) -> list[tuple[int, int, bytes]]:
    output = disassemble(path, objdump, data, export_dir_off)
    matches: list[tuple[int, int, bytes]] = []
    for line in output.splitlines():
        m = DISASM_RE.match(line)
        if not m:
            continue
        insn_bytes = bytes.fromhex(m.group(2))
        mnemonic = m.group(3)
        if mnemonic in ('nopl', 'nopw') or (mnemonic == 'nop' and len(insn_bytes) >= 3):
            if b'\x0f\x1f' in insn_bytes:
                matches.append((int(m.group(1), 16), len(insn_bytes), insn_bytes))
    return matches


def process_dll(path: Path, objdump: str, check_only: bool) -> tuple[Path, bool, int]:
    data = path.read_bytes()
    pe = parse_pe32(data)
    if pe is None:
        return path, False, 0
    if b'\x0f\x1f' not in data:
        return path, True, 0
    matches = find_nop_matches(path, objdump, data, pe['export_dir_off'])
    if not matches:
        return path, True, 0
    if check_only:
        return path, True, len(matches)
    reloc_rvas = collect_reloc_rvas(data, pe['sections'], pe['reloc_rva'], pe['reloc_size'])
    buf = bytearray(data)
    for va, length, insn_bytes in matches:
        rva = va - pe['image_base']
        file_off = rva_to_offset(pe['sections'], rva, length, exec_only=True)
        if file_off is None or file_off + length > len(buf):
            raise RuntimeError(f'{path}: invalid RVA 0x{rva:x} for 0F 1F NOP')
        if bytes(buf[file_off:file_off + length]) != insn_bytes:
            raise RuntimeError(f'{path}: byte mismatch at RVA 0x{rva:x}')
        if any((rva + i) in reloc_rvas for i in range(length)):
            raise RuntimeError(f'{path}: 0F 1F NOP at RVA 0x{rva:x} overlaps .reloc')
        buf[file_off:file_off + length] = b'\x90' * length
    if pe['checksum'] != 0:
        new_checksum = compute_pe_checksum(bytes(buf), pe['checksum_off'])
        struct.pack_into('<I', buf, pe['checksum_off'], new_checksum)
    new_data = bytes(buf)
    path.write_bytes(new_data)
    remaining = find_nop_matches(path, objdump, new_data, pe['export_dir_off'])
    if remaining:
        raise RuntimeError(f'{path}: {len(remaining)} 0F 1F NOPs remained after patching')
    return path, True, len(matches)


def update_manifest(manifest_path: Path, modified_paths: list[Path]) -> int:
    if not modified_paths:
        return 0
    resolved_manifest = manifest_path.resolve()
    wine_dir = resolved_manifest.parent.parent
    manifest = json.loads(resolved_manifest.read_text(encoding='utf-8'))
    entries: dict[str, dict] = {}
    for entry in manifest['files']:
        folder = entry['path'].strip('/')
        key = f'{folder}/{entry["name"]}' if folder else entry['name']
        entries[key] = entry
    updated = 0
    for dll_path in modified_paths:
        try:
            rel = dll_path.resolve().relative_to(wine_dir).as_posix()
        except ValueError:
            continue
        entry = entries.get(rel)
        if entry is None:
            continue
        data = dll_path.read_bytes()
        entry['size'] = len(data)
        entry['sha256'] = hashlib.sha256(data).hexdigest()
        if 'compressed' in entry:
            packed = zlib.compress(data, 9)
            entry['compressed']['size'] = len(packed)
            entry['compressed']['sha256'] = hashlib.sha256(packed).hexdigest()
        updated += 1
    if updated:
        resolved_manifest.write_text(
            json.dumps(manifest, indent=1, ensure_ascii=False) + '\n',
            encoding='utf-8',
        )
    return updated


def main() -> int:
    parser = argparse.ArgumentParser(description='Flatten 0F 1F multi-byte NOPs in i386 PE DLLs.')
    parser.add_argument('paths', nargs='+', help='syswow64 directory or .dll files')
    parser.add_argument('--objdump', help='path to objdump / llvm-objdump')
    parser.add_argument('--manifest', help='path to horizon-dlls/manifest.json to update')
    parser.add_argument('--check', action='store_true', help='verify zero 0F 1F NOPs without modifying files')
    args = parser.parse_args()

    objdump = find_objdump(args.objdump)
    dlls = collect_dlls(args.paths)
    pe32_count = 0
    modified_dlls = 0
    total_nops = 0
    modified_paths: list[Path] = []
    workers = min(8, os.cpu_count() or 4)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(lambda dll: process_dll(dll, objdump, args.check), dlls))
    for dll_path, is_pe32, count in results:
        if not is_pe32:
            continue
        pe32_count += 1
        if count:
            modified_dlls += 1
            total_nops += count
            modified_paths.append(dll_path)
            if dll_path.name.lower() in ('user32.dll', 'kernel32.dll', 'ntdll.dll'):
                print(f'{dll_path.name}: {count} 0F 1F NOPs')
    if args.check:
        print(f'checked {pe32_count} PE32 DLLs: {total_nops} 0F 1F NOPs in {modified_dlls} files')
        return 1 if total_nops else 0
    if args.manifest:
        updated_entries = update_manifest(Path(args.manifest), modified_paths)
        print(f'updated {updated_entries} entries in {args.manifest}')
    print(f'flattened {total_nops} 0F 1F NOPs across {modified_dlls}/{pe32_count} PE32 DLLs')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
