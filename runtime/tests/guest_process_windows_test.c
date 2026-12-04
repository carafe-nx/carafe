#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

static DWORD test_window(void)
{
    HWND window = CreateWindowExW(0, L"STATIC", L"Guest process window", WS_OVERLAPPEDWINDOW,
                                  0, 0, 64, 64, NULL, NULL, GetModuleHandleW(NULL), NULL);
    if (!window) return GetLastError();
    if (!IsWindow(window)) return ERROR_INVALID_WINDOW_HANDLE;
    if (!DestroyWindow(window)) return GetLastError();
    return 0;
}

#ifdef GUEST_PROCESS_CHILD
int wmain(void)
{
    return test_window();
}
#else
static DWORD run_child(const wchar_t *path)
{
    STARTUPINFOW startup = {0};
    PROCESS_INFORMATION process;
    DWORD code;

    startup.cb = sizeof(startup);
    if (!CreateProcessW(path, NULL, NULL, NULL, FALSE, 0, NULL, NULL, &startup, &process))
        return 0x80000000u | GetLastError();
    if (WaitForSingleObject(process.hProcess, 10000) != WAIT_OBJECT_0)
    {
        TerminateProcess(process.hProcess, ERROR_TIMEOUT);
        code = ERROR_TIMEOUT;
    }
    else if (!GetExitCodeProcess(process.hProcess, &code)) code = 0x80000000u | GetLastError();
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return code;
}

int wmain(int argc, wchar_t **argv)
{
    static const wchar_t *children[] = {L"guest-window-x86.exe", L"guest-window-x64.exe"};
    wchar_t path[MAX_PATH], *file;
    DWORD size, code;
    unsigned int failed = 0, repeat = 6;
    FILE *log;

    if (argc > 1) repeat = wcstoul(argv[1], NULL, 10);
    if (!repeat || repeat > 256) return 1;
    log = fopen("C:\\guest-window-results.txt", "w");
    if (!log) log = stderr;
    code = test_window();
    fprintf(log, "parent window=%08lx\n", code);
    fflush(log);
    if (code) return 1;
    size = GetModuleFileNameW(NULL, path, MAX_PATH);
    if (!size || size >= MAX_PATH || !(file = wcsrchr(path, L'\\'))) return 1;
    ++file;
    for (unsigned int i = 0; i < repeat; ++i)
    {
        for (unsigned int a = 0; a < 2; ++a)
        {
            if (wcscpy_s(file, MAX_PATH - (file - path), children[a])) return 1;
            code = run_child(path);
            fprintf(log, "child %u x%s exit=%08lx\n", i + 1, a ? "64" : "86", code);
            fflush(log);
            failed += !!code;
        }
    }
    fprintf(log, "guest process windows: %s (%u of %u failed)\n", failed ? "failed" : "ok", failed, 2 * repeat);
    fclose(log);
    return !!failed;
}
#endif
