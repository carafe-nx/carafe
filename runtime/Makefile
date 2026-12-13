ROOT := $(abspath $(CURDIR)/..)
AUTORUN := $(ROOT)/external/autorun
WINE := $(AUTORUN)/horizon-wine
BUILD := $(CURDIR)/build
PE := $(BUILD)/wine-pe
SWITCH := $(BUILD)/wine-switch
NPDM := $(BUILD)/npdm
OUT ?= $(ROOT)/app/crates/carafe-desktop/resources/runtime

JOBS ?= $(shell nproc)
TITLE_ID ?= 055d76078fd54000
ADDRESS_SPACE ?= 39
SAVE_SIZE ?= 0x10000000
SAVE_JOURNAL_SIZE ?= 0x4000000

OVERLAY_OBJECTS := $(SWITCH)/CMakeFiles/wine-nx-runtime.dir$(CURDIR)/overlay
ORCHESTRATOR_OBJECTS := $(SWITCH)/CMakeFiles/wine-nx-runtime.dir$(CURDIR)/orchestrator
FEX_SRC := $(BUILD)/fex-src
FEX_BUILD := $(BUILD)/fex-wow64
FEX_PATCHES := $(sort $(wildcard $(CURDIR)/patches/fex/*.patch))
DXVK_SRC := $(BUILD)/dxvk-src
DXVK_BUILD := $(BUILD)/dxvk
DXVK_PATCHES := $(sort $(wildcard $(CURDIR)/patches/dxvk/*.patch))
DXWRAPPER_BUILD := $(BUILD)/dxwrapper
PE_MODULES := $(BUILD)/wine-pe-modules
PE_PATCHES := $(sort $(wildcard $(CURDIR)/patches/wine-pe/*.patch))
MEDIA_SRC := $(BUILD)/ffmpeg-source
MONO_VERSION := 11.3.0
MONO_ARCHIVE := $(BUILD)/wine-mono-$(MONO_VERSION)-arm64.tar.xz
MONO_URL := https://github.com/wine-mono/wine-mono/releases/download/wine-mono-$(MONO_VERSION)/wine-mono-$(MONO_VERSION)-arm64.tar.xz

.PHONY: all fetch check-image headers orchestrator-test log-budget-test section-memory-test overlapped-pipe-test guest-process-windows-test wine pe fex dxvk loader layout layout-files quick clean

all: layout

fetch:
	git -C $(ROOT) submodule update --init --depth 1 external/autorun external/nx-hbloader
	git -C $(AUTORUN) submodule update --init --depth 1 horizon-dlls
	sh $(WINE)/tools/bootstrap-box64-core.sh
	sh $(WINE)/tools/bootstrap-wma.sh

check-image: fetch
	@image="$$(sed -n 's/^FROM \([^@]*\).*/\1/p' $(ROOT)/docker/Dockerfile)"; \
	autorun="$$(cat $(WINE)/switch-dev.txt)"; \
	if [ "$$image" != "$$autorun" ]; then \
		echo "docker/Dockerfile uses $$image, Autorun needs $$autorun" >&2; \
		exit 1; \
	fi

$(PE)/Makefile: | check-image
	mkdir -p $(PE)
	cd $(PE) && $(AUTORUN)/configure --enable-archs=aarch64,arm64ec,i386 \
		--enable-winebox64=aarch64 --enable-winebox64ec=arm64ec \
		i386_CFLAGS="-O2 -march=i586 -msse2" \
		--disable-tests --without-x --without-freetype --without-alsa --without-pulse \
		--without-dbus --without-fontconfig --without-udev --without-usb \
		--without-gstreamer --enable-winegstreamer --without-vulkan

headers: $(PE)/Makefile
	$(MAKE) -C $(PE) -j$(JOBS) include/all

$(MEDIA_SRC)/configure: $(CURDIR)/media/configure.in
	mkdir -p $(MEDIA_SRC)
	sed 's|@FFMPEG@|$(WINE)/vendor/ffmpeg|' $< > $@
	cp $(WINE)/vendor/ffmpeg/COPYING.LGPLv2.1 $(MEDIA_SRC)/

$(SWITCH)/build.ninja: | headers $(MEDIA_SRC)/configure
	cmake -S $(WINE) -B $(SWITCH) -G Ninja \
		-DCMAKE_TOOLCHAIN_FILE=$(WINE)/cmake/switch-devkitA64.cmake \
		-DWINE_NX_FFMPEG_SOURCE=$(MEDIA_SRC) \
		-DWINE_NX_PE_BUILD_DIR=$(PE) -DWINE_NX_AMD64=ON -DWINE_NX_FEX=ON \
		-DWINE_NX_BOX64_INTERPRETER=ON -DWINE_NX_BOX64_DYNAREC=ON \
		-DWINE_NX_USB_STORAGE=ON -DWINE_NX_BOOT_BUNDLE= -DCMAKE_BUILD_TYPE=Release \
		-DCMAKE_PROJECT_INCLUDE=$(CURDIR)/overlay/carafe-overlay.cmake \
		"-DCARAFE_OVERLAY_DEFINITIONS=CARAFE_SAVE_SIZE=$(SAVE_SIZE);CARAFE_SAVE_JOURNAL_SIZE=$(SAVE_JOURNAL_SIZE)"

orchestrator-test:
	mkdir -p $(BUILD)
	cc -std=c11 -O2 -Wall -Wextra -Werror -o $(BUILD)/orchestrator-test \
		$(CURDIR)/orchestrator/test/orchestrator_test.c $(CURDIR)/orchestrator/orchestrator_policy.c
	$(BUILD)/orchestrator-test

log-budget-test:
	python3 $(CURDIR)/tests/log_budget_test.py $(WINE)/source/runtime.c $(CURDIR)/patches/autorun

overlapped-pipe-test:
	mkdir -p $(BUILD)/overlapped-pipe-test/x86 $(BUILD)/overlapped-pipe-test/x64
	i686-w64-mingw32-clang -std=c11 -O2 -Wall -Wextra -Werror -municode \
		-o $(BUILD)/overlapped-pipe-test/x86/overlapped-pipe-test.exe $(CURDIR)/tests/overlapped_pipe_test.c
	x86_64-w64-mingw32-clang -std=c11 -O2 -Wall -Wextra -Werror -municode \
		-o $(BUILD)/overlapped-pipe-test/x64/overlapped-pipe-test.exe $(CURDIR)/tests/overlapped_pipe_test.c

guest-process-windows-test:
	mkdir -p $(BUILD)/guest-process-windows-test
	x86_64-w64-mingw32-clang -std=c11 -O2 -Wall -Wextra -Werror -municode \
		-o $(BUILD)/guest-process-windows-test/guest-process-windows-test.exe $(CURDIR)/tests/guest_process_windows_test.c -luser32
	i686-w64-mingw32-clang -std=c11 -O2 -Wall -Wextra -Werror -municode -DGUEST_PROCESS_CHILD \
		-o $(BUILD)/guest-process-windows-test/guest-window-x86.exe $(CURDIR)/tests/guest_process_windows_test.c -luser32
	x86_64-w64-mingw32-clang -std=c11 -O2 -Wall -Wextra -Werror -municode -DGUEST_PROCESS_CHILD \
		-o $(BUILD)/guest-process-windows-test/guest-window-x64.exe $(CURDIR)/tests/guest_process_windows_test.c -luser32

section-memory-test:
	mkdir -p $(BUILD)/section-memory-test/dlls/ntdll/unix
	cp $(AUTORUN)/dlls/ntdll/unix/horizon_memfile.h $(BUILD)/section-memory-test/dlls/ntdll/unix/
	cp $(AUTORUN)/dlls/ntdll/unix/horizon.c $(BUILD)/section-memory-test/dlls/ntdll/unix/
	@for patch in $(sort $(wildcard $(CURDIR)/patches/autorun/*.patch)); do \
		if grep -Eq '^[+][+][+] b/dlls/ntdll/unix/(horizon_memfile\.h|horizon\.c)([[:space:]]|$$)' "$$patch"; then \
			patch --batch --forward -p1 -d $(BUILD)/section-memory-test -i "$$patch" || exit 1; \
		fi; \
	done
	cc -std=c11 -D_GNU_SOURCE -O2 -Wall -Wextra -Werror -pthread \
		-I$(BUILD)/section-memory-test/dlls/ntdll/unix \
		-o $(BUILD)/section-memory-test/regression $(CURDIR)/tests/section_memory_test.c
	$(BUILD)/section-memory-test/regression
	cc -std=c11 -D_GNU_SOURCE -O2 -Wall -Wextra -Werror -pthread \
		-I$(BUILD)/section-memory-test/dlls/ntdll/unix \
		-include $(CURDIR)/tests/section_memory_compat.h \
		-o $(BUILD)/section-memory-test/compatibility $(WINE)/tests/horizon_memfile.c
	$(BUILD)/section-memory-test/compatibility
	python3 $(CURDIR)/tests/anonymous_mapping_test.py \
		$(BUILD)/section-memory-test/dlls/ntdll/unix/horizon.c $(BUILD)/section-memory-test
	python3 $(CURDIR)/tests/section_mapping_test.py \
		$(BUILD)/section-memory-test/dlls/ntdll/unix/horizon.c $(BUILD)/section-memory-test
	mkdir -p $(BUILD)/section-memory-test/horizon-wine/source
	cp $(WINE)/source/native_heap.c $(BUILD)/section-memory-test/horizon-wine/source/
	@for patch in $(sort $(wildcard $(CURDIR)/patches/autorun/*.patch)); do \
		if grep -q '^+++ b/horizon-wine/source/native_heap.c' "$$patch"; then \
			patch --batch --forward -p1 -d $(BUILD)/section-memory-test -i "$$patch" || exit 1; \
		fi; \
	done
	/opt/devkitpro/devkitA64/bin/aarch64-none-elf-gcc -std=gnu11 -O2 -ffunction-sections -fdata-sections \
		-I/opt/devkitpro/libnx/include -I$(WINE)/source \
		-I$(BUILD)/section-memory-test/dlls/ntdll/unix -nostdlib -static -Wl,--gc-sections -Wl,-e,_start \
		-Wl,--wrap=_sbrk_r,--wrap=_free_r,--wrap=_malloc_usable_size_r,--wrap=_mallinfo_r \
		-Wl,--wrap=_memalign_r,--wrap=_realloc_r,--wrap=_malloc_r,--wrap=_calloc_r \
		-o $(BUILD)/section-memory-test/newlib $(CURDIR)/tests/section_memory_newlib.c \
		$(BUILD)/section-memory-test/horizon-wine/source/native_heap.c -lc -lgcc
	@if [ "$$(uname -m)" = aarch64 ]; then \
		$(BUILD)/section-memory-test/newlib; \
	elif command -v qemu-aarch64 >/dev/null 2>&1; then \
		qemu-aarch64 $(BUILD)/section-memory-test/newlib; \
	else \
		echo "newlib section regression compiled; execution requires AArch64 Linux or qemu-aarch64"; \
	fi

wine: headers orchestrator-test section-memory-test $(MEDIA_SRC)/configure $(SWITCH)/build.ninja
	grep -qx 'WINE_NX_FFMPEG_SOURCE:PATH=$(MEDIA_SRC)' $(SWITCH)/CMakeCache.txt || \
		cmake -S $(WINE) -B $(SWITCH) -DWINE_NX_FFMPEG_SOURCE=$(MEDIA_SRC)
	rm -rf $(OVERLAY_OBJECTS) $(ORCHESTRATOR_OBJECTS)
	cmake --build $(SWITCH) --target wine-nx-runtime-nro -j $(JOBS)
	rm -rf $(SWITCH)/stage
	python3 $(WINE)/tools/package-amd64.py --build $(SWITCH) --fex --vulkan --dxvk --vkd3d \
		--stage-output $(SWITCH)/stage

pe: headers
	JOBS=$(JOBS) sh $(CURDIR)/wine-pe/build-pe.sh $(AUTORUN) $(PE) $(PE_MODULES) $(PE_PATCHES)

fex: fetch
	JOBS=$(JOBS) sh $(CURDIR)/fex/build-fex.sh $(AUTORUN) $(FEX_SRC) $(FEX_BUILD) $(FEX_PATCHES)

dxvk: fetch
	JOBS=$(JOBS) sh $(CURDIR)/dxvk/build-dxvk.sh $(AUTORUN) $(DXVK_SRC) $(DXVK_BUILD) $(DXVK_PATCHES)

loader: fetch
	$(MAKE) -B -C loader

$(MONO_ARCHIVE):
	mkdir -p $(BUILD)
	curl -fL --retry 3 -o $@.part $(MONO_URL)
	mv $@.part $@

layout:
	python3 $(CURDIR)/publish-layout.py "$(OUT)" "$(BUILD)/.layout.lock" "$(MAKE_COMMAND)" layout-files

layout-files: wine pe fex dxvk loader $(MONO_ARCHIVE)
	@test -f $(DXWRAPPER_BUILD)/stamp || \
		{ echo "dxwrapper is not built: run docker compose run --rm dxwrapper first" >&2; exit 1; }
	rm -rf $(NPDM)
	mkdir -p $(OUT)/exefs $(OUT)/control $(OUT)/logo $(OUT)/symbols $(OUT)/romfs/switch \
		$(OUT)/romfs/carafe/loading $(OUT)/romfs/carafe/fonts $(NPDM)
	python3 -c 'import json, sys; src, dst, tid, space = sys.argv[1:]; n = json.load(open(src)); \
		t = "0x" + tid; n["name"] = "Application"; \
		n["title_id"] = n["title_id_range_min"] = n["title_id_range_max"] = t; \
		n["address_space_type"] = {"39": 3, "32": 2}[space]; n["system_resource_size"] = "0x1000000"; \
		json.dump(n, open(dst, "w"), indent=4)' \
		$(CURDIR)/loader/carafe-loader.json $(NPDM)/carafe-runtime.json $(TITLE_ID) $(ADDRESS_SPACE)
	npdmtool $(NPDM)/carafe-runtime.json $(OUT)/exefs/main.npdm 2>&1 | grep -v 'field not present' || true
	test -s $(OUT)/exefs/main.npdm
	cp loader/build/carafe-loader.nso $(OUT)/exefs/main
	cp $(DEVKITPRO)/libnx/default_icon.jpg $(OUT)/control/icon_AmericanEnglish.dat
	cp $(ROOT)/assets/switch/NintendoLogo.png $(ROOT)/assets/switch/StartupMovie.gif $(OUT)/logo/
	cp -r $(AUTORUN)/horizon-dlls/switch/. $(OUT)/romfs/switch/
	python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/system32 libwow64fex.dll \
		$(FEX_BUILD)/Bin/libwow64fex.dll
	python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/system32 wow64.dll \
		$(PE_MODULES)/aarch64-windows/wow64.dll
	python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/system32 ntdll.dll \
		$(PE_MODULES)/aarch64-windows/ntdll.dll
	python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/syswow64 ntdll.dll \
		$(PE_MODULES)/i386-windows/ntdll.dll
	for dll in dinput.dll dinput8.dll kernelbase.dll kernel32.dll; do \
		python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/system32 $$dll \
			$(PE_MODULES)/aarch64-windows/$$dll && \
		python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/syswow64 $$dll \
			$(PE_MODULES)/i386-windows/$$dll || exit 1; \
	done
	python3 $(CURDIR)/fex/use-dll.py $(OUT)/romfs drive_c/windows/syswow64 ddraw.dll $(DXWRAPPER_BUILD)/ddraw.dll
	cp $(DXWRAPPER_BUILD)/dxwrapper.dll $(DXWRAPPER_BUILD)/dxwrapper.ini $(OUT)/romfs/switch/wine/drive_c/windows/syswow64/
	python3 $(CURDIR)/winrt/add-winrt-classes.py $(OUT)/romfs $(AUTORUN)
	python3 $(CURDIR)/dshow/add-directshow-filters.py $(OUT)/romfs
	cp -r $(SWITCH)/stage/switch/. $(OUT)/romfs/switch/
	python3 $(CURDIR)/dxvk/use-dxvk.py $(OUT)/romfs $(DXVK_BUILD) $(DXVK_SRC)
	python3 $(CURDIR)/wine-pe/flatten-i386-nops.py --manifest $(OUT)/romfs/switch/wine/horizon-dlls/manifest.json $(OUT)/romfs/switch/wine/drive_c/windows/syswow64
	cp $(SWITCH)/wine-nx-runtime.elf $(OUT)/symbols/
	cp $(ROOT)/assets/switch/NintendoLogo.png $(ROOT)/assets/switch/StartupMovie.gif \
		$(OUT)/romfs/carafe/loading/
	cp $(CURDIR)/overlay/fonts/*.ttf $(OUT)/romfs/carafe/fonts/
	cp $(CURDIR)/overlay/fonts/OFL.txt $(OUT)/romfs/switch/wine/licenses/MPLUS1p-OFL-1.1.txt
	cp $(DXWRAPPER_BUILD)/License.txt $(OUT)/romfs/switch/wine/licenses/dxwrapper.txt
	python3 $(CURDIR)/mono/use-mono.py $(OUT)/mono $(MONO_ARCHIVE) $(WINE)
	@echo "runtime: $$(find $(OUT)/romfs -type f | wc -l) files in romfs, $$(du -sh $(OUT) | cut -f1) in $(OUT)"

quick: orchestrator-test section-memory-test
	@test -f $(OUT)/romfs/switch/wine/build-manifest.json || { echo "no runtime laid out yet: run make first" >&2; exit 1; }
	rm -rf $(OVERLAY_OBJECTS) $(ORCHESTRATOR_OBJECTS)
	cmake --build $(SWITCH) --target wine-nx-runtime-nro -j $(JOBS)
	cp $(SWITCH)/wine-nx-runtime.nro $(OUT)/romfs/switch/wine/wine-nx-runtime.nro
	cp $(SWITCH)/wine-nx-runtime.elf $(OUT)/symbols/
	python3 -c 'import hashlib, json, sys; path, nro = sys.argv[1:]; m = json.load(open(path)); \
		m["files"]["wine-nx-runtime.nro"] = hashlib.sha256(open(nro, "rb").read()).hexdigest(); \
		open(path, "w").write(json.dumps(m, indent=2) + "\n")' \
		$(OUT)/romfs/switch/wine/build-manifest.json $(OUT)/romfs/switch/wine/wine-nx-runtime.nro
	@echo "runtime: wine-nx-runtime.nro rebuilt into $(OUT)"

clean:
	rm -rf $(BUILD) $(OUT)
	$(MAKE) -C loader clean
