# Carafe Roadmap

Strategic milestones open for community visibility and contributions. Smaller bugs live in Issues; completed milestones live in git history.

## In Progress

- **Independent carafe-runtime** (`carafe-runtime`, `carafe-lab`)
  - **Goal:** Build the Switch compatibility runtime (Wine, FEX, Mesa NVK/Zink, DXVK) independently from upstream components without external forks.
  - **Verification:** Clean containerized build, host test suite, and live verification on reference games.
  - **Out of scope:** App release integration (tracked separately); Rust memory module rewrite

## Up Next

- **Deliver carafe-runtime via GitHub Releases** (`carafe`, `carafe-runtime`)
  - **Goal:** Download versioned carafe-runtime releases with SHA256 verification, offline caching, and runtime-driven settings schema while removing legacy autorun.
  - **Verification:** NSP build succeeds from a cached release archive and passes reference game checks.
  - **Out of scope:** Maintaining a dual-runtime switcher; Changing existing game save formats

## On the Horizon

- **Rust memory allocator module for carafe-runtime** (`carafe-runtime`, `carafe-probe`, `carafe-lab`)
  - **Goal:** Replace the virtual address space allocator with a safer Rust implementation to handle fragmented 32-bit and Unity titles without OOM crashes.
  - **Verification:** Unit tests, memory probes, and stable runs on fragmented titles and reference games.
  - **Out of scope:** Breaking the C11 module ABI; Changing Mesa NVK GPU allocations
- **Carafe releases for macOS and Linux** (`carafe`)
  - **Goal:** Publish ready-to-run desktop packages for macOS and Linux so users can build game NSPs without Windows.
  - **Verification:** Automated CI artifacts launch cleanly and produce a valid NSP on both macOS and Linux.
  - **Out of scope:** Apple notarization on the initial release
- **USB save backup, restore, and PC-to-Switch save migration** (`carafe`)
  - **Goal:** Back up and restore game saves over USB and migrate existing PC save files into Switch game containers.
  - **Verification:** Round-trip backup, restore, and PC save import verified without data loss on a reference title.
  - **Out of scope:** Cloud save synchronization
- **Library search, sorting, and multi-language NSP metadata** (`carafe`)
  - **Goal:** Filter and sort large game libraries in the UI and embed localized game titles and publishers into NSP metadata.
  - **Verification:** UI unit/component checks for library search/sort and NACP metadata verification on generated NSPs.
  - **Out of scope:** Online metadata scraping
- **Mod detection and missing-DLL guidance in build wizard and console** (`carafe`, `carafe-runtime`)
  - **Goal:** Warn in the build wizard when a game folder contains proxy DLLs or mods, report missing DLL names on console, and let users bundle them in the wizard.
  - **Verification:** Wizard flags proxy DLLs accurately; a missing-DLL test reports the exact filename and runs once bundled.
  - **Out of scope:** Automatic downloading of third-party DLLs
- **Positional controller layout option and gamepad MessageBox navigation** (`carafe`, `carafe-runtime`)
  - **Goal:** Allow mapping gamepad buttons by physical position rather than labels, and answer Win32 MessageBox dialogs using controller buttons instead of touch only.
  - **Verification:** Input verification confirms positional mapping and gamepad button confirmation on a Win32 MessageBox.
  - **Out of scope:** Full custom keyboard macro editor
- **Persistent translated-code cache across runs** (`carafe-runtime`, `carafe-lab`)
  - **Goal:** Persist and pre-warm FEX translated code between launches to cut startup time and gameplay stutter on Switch.
  - **Verification:** Measurable cold vs warm startup improvement on reference titles with safe version invalidation.
  - **Out of scope:** Sharing unvalidated caches across incompatible runtime builds
