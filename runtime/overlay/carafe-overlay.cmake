include_guard(GLOBAL)

set(CARAFE_OVERLAY_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_overlay.c")
set(CARAFE_LOADING_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_loading.c")
set(CARAFE_ERROR_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_error.c")
set(CARAFE_DRAW_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_draw.c")
set(CARAFE_TEXT_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_text.c")
set(CARAFE_SETTINGS_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_settings.c")
set(CARAFE_MENU_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_menu.c")
set(CARAFE_REGISTRY_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_registry.c")
set(CARAFE_DIAG_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_diag.c")
set(CARAFE_BENCH_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_bench.c")
set(CARAFE_WAITS_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_waits.c")
set(CARAFE_FEX_STATS_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_fex_stats.c")
set(CARAFE_LOCK_BOOST_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_lock_boost.c")
set(CARAFE_MESA_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_mesa.c")
set(CARAFE_HID_FILE "${CMAKE_CURRENT_LIST_DIR}/carafe_hid.c")
set(CARAFE_HID_KERNEL_HEADER "${CMAKE_CURRENT_LIST_DIR}/carafe_hid_kernel.h")
set(CARAFE_ORCHESTRATOR_FILE "${CMAKE_CURRENT_LIST_DIR}/../orchestrator/orchestrator.c")
set(CARAFE_ORCHESTRATOR_POLICY_FILE "${CMAKE_CURRENT_LIST_DIR}/../orchestrator/orchestrator_policy.c")
set(CARAFE_PATCH_DIR "${CMAKE_CURRENT_LIST_DIR}/../patches/autorun")
set(CARAFE_WRAPPED_SYMBOLS
    wine_nx_osk_visible
    wine_nx_osk_generation
    wine_nx_osk_frame
    wine_nx_osk_copy
    wine_nx_osk_input
    wine_nx_threads_report_stalled
    wine_nx_thread_report
    wine_nx_thread_balance
    wine_nx_compositor_cursor
    svcArbitrateLock
    horizon_futex_wait
    horizon_server_sync_call
    main
    pthread_create
    util_queue_init
)

function(carafe_patch_target_sources original copy)
    get_property(targets DIRECTORY "${CMAKE_SOURCE_DIR}" PROPERTY BUILDSYSTEM_TARGETS)
    foreach(target IN LISTS targets)
        get_target_property(sources ${target} SOURCES)
        if(NOT sources)
            continue()
        endif()
        set(replaced FALSE)
        set(patched_sources "")
        foreach(source IN LISTS sources)
            get_filename_component(absolute "${source}" ABSOLUTE BASE_DIR "${CMAKE_SOURCE_DIR}")
            if(absolute STREQUAL original)
                list(APPEND patched_sources "${copy}")
                set(replaced TRUE)
            else()
                list(APPEND patched_sources "${source}")
            endif()
        endforeach()
        if(replaced)
            get_filename_component(original_dir "${original}" DIRECTORY)
            set_property(SOURCE "${copy}" DIRECTORY "${CMAKE_SOURCE_DIR}"
                APPEND PROPERTY COMPILE_OPTIONS "-iquote${original_dir}")
            set_property(TARGET ${target} PROPERTY SOURCES "${patched_sources}")
            message(STATUS "Carafe patch: ${target} builds ${copy}")
        endif()
    endforeach()
endfunction()

function(carafe_apply_patches)
    get_filename_component(autorun_root "${CMAKE_SOURCE_DIR}/.." ABSOLUTE)
    file(GLOB patches CONFIGURE_DEPENDS "${CARAFE_PATCH_DIR}/*.patch")
    list(SORT patches)
    set(copied "")
    foreach(patch IN LISTS patches)
        set_property(DIRECTORY "${CMAKE_SOURCE_DIR}" APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${patch}")
        file(STRINGS "${patch}" targets REGEX "^\\+\\+\\+ b/")
        list(LENGTH targets target_count)
        if(NOT target_count EQUAL 1)
            message(FATAL_ERROR "Carafe patch ${patch}: one file per patch, found ${target_count}")
        endif()
        string(REGEX REPLACE "^\\+\\+\\+ b/([^\t ]+).*$" "\\1" relative "${targets}")
        set(original "${autorun_root}/${relative}")
        set(copy_root "${CMAKE_BINARY_DIR}/carafe-patched")
        set(copy "${copy_root}/${relative}")
        list(FIND copied "${relative}" seen)
        if(seen EQUAL -1)
            get_filename_component(copy_dir "${copy}" DIRECTORY)
            file(MAKE_DIRECTORY "${copy_dir}")
            file(COPY_FILE "${original}" "${copy}")
            list(APPEND copied "${relative}")
        endif()
        execute_process(
            COMMAND patch --batch --forward -p1 -d "${copy_root}" -i "${patch}"
            RESULT_VARIABLE result
            OUTPUT_VARIABLE output
            ERROR_VARIABLE output
        )
        if(NOT result EQUAL 0)
            message(FATAL_ERROR "Carafe patch ${patch} does not apply:\n${output}")
        endif()
        if(seen EQUAL -1)
            set_property(DIRECTORY "${CMAKE_SOURCE_DIR}" APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${original}")
            carafe_patch_target_sources("${original}" "${copy}")
        endif()
    endforeach()
endfunction()

function(carafe_add_overlay)
    if(NOT TARGET wine-nx-runtime)
        message(FATAL_ERROR "Carafe overlay: target wine-nx-runtime not found")
    endif()
    target_sources(
        wine-nx-runtime
        PRIVATE "${CARAFE_OVERLAY_FILE}" "${CARAFE_LOADING_FILE}" "${CARAFE_ERROR_FILE}" "${CARAFE_DIAG_FILE}"
            "${CARAFE_BENCH_FILE}" "${CARAFE_WAITS_FILE}" "${CARAFE_FEX_STATS_FILE}"
            "${CARAFE_LOCK_BOOST_FILE}" "${CARAFE_MESA_FILE}" "${CARAFE_DRAW_FILE}" "${CARAFE_TEXT_FILE}"
            "${CARAFE_SETTINGS_FILE}" "${CARAFE_MENU_FILE}" "${CARAFE_REGISTRY_FILE}" "${CARAFE_ORCHESTRATOR_FILE}"
            "${CARAFE_ORCHESTRATOR_POLICY_FILE}"
    )
    get_filename_component(carafe_autorun "${CMAKE_SOURCE_DIR}/.." ABSOLUTE)
    set(carafe_winebus "${carafe_autorun}/dlls/winebus.sys")
    set(carafe_hidparse "${carafe_autorun}/dlls/hidparse.sys/main.c")
    target_sources(wine-nx-runtime PRIVATE "${CARAFE_HID_FILE}" "${carafe_winebus}/hid.c" "${carafe_hidparse}")
    set_source_files_properties(
        "${CARAFE_HID_FILE}" "${carafe_winebus}/hid.c"
        PROPERTIES INCLUDE_DIRECTORIES "${carafe_winebus}"
    )
    set_property(SOURCE "${CARAFE_HID_FILE}" APPEND PROPERTY COMPILE_OPTIONS -std=gnu11)
    set_property(SOURCE "${carafe_hidparse}" APPEND PROPERTY COMPILE_OPTIONS -include "${CARAFE_HID_KERNEL_HEADER}")
    target_compile_definitions(wine-nx-runtime PRIVATE ${CARAFE_OVERLAY_DEFINITIONS})
    set_source_files_properties(
        "${CARAFE_LOADING_FILE}"
        "${CARAFE_ERROR_FILE}"
        "${CARAFE_DRAW_FILE}"
        "${CARAFE_TEXT_FILE}"
        "${CARAFE_SETTINGS_FILE}"
        "${CARAFE_MENU_FILE}"
        "${CARAFE_REGISTRY_FILE}"
        PROPERTIES
            INCLUDE_DIRECTORIES "${CMAKE_BINARY_DIR}/carafe-patched/horizon-wine/source;${CMAKE_SOURCE_DIR}/source;$ENV{DEVKITPRO}/portlibs/switch/include/SDL2"
            COMPILE_DEFINITIONS _REENTRANT
    )
    foreach(symbol IN LISTS CARAFE_WRAPPED_SYMBOLS)
        target_link_options(wine-nx-runtime PRIVATE "LINKER:--wrap=${symbol}")
    endforeach()
    carafe_apply_patches()
    message(STATUS "Carafe overlay: overlay, loading and error screens, settings menu, registry, lock waits and diagnostics added to wine-nx-runtime")
endfunction()

cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL carafe_add_overlay)
