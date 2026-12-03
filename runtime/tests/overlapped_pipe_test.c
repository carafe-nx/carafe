#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0600
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <wchar.h>

static FILE *log_file;

static void check(BOOL condition, const char *what)
{
    if (condition) return;
    fprintf(log_file, "%s failed: %lu\n", what, GetLastError());
    fclose(log_file);
    ExitProcess(1);
}

static HANDLE open_writer(const wchar_t *name)
{
    SECURITY_ATTRIBUTES security = {sizeof(security), NULL, TRUE};
    HANDLE writer = CreateFileW(name, GENERIC_WRITE, 0, &security, OPEN_EXISTING, 0, NULL);
    check(writer != INVALID_HANDLE_VALUE, "CreateFileW");
    return writer;
}

static HANDLE create_reader(wchar_t *name, unsigned int id)
{
    HANDLE reader;

    swprintf(name, 80, L"\\\\.\\pipe\\carafe-overlapped-test-%lu-%u", GetCurrentProcessId(), id);
    reader = CreateNamedPipeW(name, PIPE_ACCESS_INBOUND | FILE_FLAG_OVERLAPPED,
                              PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT, 1, 0, 0, 0, NULL);
    check(reader != INVALID_HANDLE_VALUE, "CreateNamedPipeW");
    return reader;
}

static void pending_read(HANDLE reader, OVERLAPPED *op, char *data, DWORD size)
{
    check(ResetEvent(op->hEvent), "ResetEvent");
    check(!ReadFile(reader, data, size, NULL, op) && GetLastError() == ERROR_IO_PENDING, "pending ReadFile");
}

int wmain(void)
{
    wchar_t name[80];
    OVERLAPPED op = {0}, cancelled = {0};
    HANDLE reader, writer, waits[2];
    DWORD count;
    char data[8], untouched = 0;

    log_file = fopen("C:\\cara137-pipe-result.txt", "w");
    if (!log_file) log_file = stderr;
    reader = create_reader(name, 0);
    writer = open_writer(name);
    op.hEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    cancelled.hEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    check(op.hEvent && cancelled.hEvent, "CreateEventW");
    check(!ConnectNamedPipe(reader, &op) && GetLastError() == ERROR_PIPE_CONNECTED, "already-connected pipe");
    check(SetHandleInformation(reader, HANDLE_FLAG_INHERIT, 0), "SetHandleInformation");
    pending_read(reader, &cancelled, &untouched, 1);
    pending_read(reader, &op, data, sizeof(data));
    check(CancelIoEx(reader, &cancelled), "CancelIoEx");
    check(WaitForSingleObject(cancelled.hEvent, 5000) == WAIT_OBJECT_0, "cancel event");
    check(!GetOverlappedResult(reader, &cancelled, &count, FALSE) && GetLastError() == ERROR_OPERATION_ABORTED,
          "cancelled result");
    check(!untouched && WaitForSingleObject(op.hEvent, 0) == WAIT_TIMEOUT, "cancel only requested read");

    check(ResetEvent(cancelled.hEvent), "ResetEvent");
    check(WriteFile(writer, "abc", 3, &count, NULL) && count == 3, "WriteFile");
    waits[0] = cancelled.hEvent;
    waits[1] = op.hEvent;
    check(WaitForMultipleObjects(2, waits, FALSE, 5000) == WAIT_OBJECT_0 + 1, "read event");
    check(GetOverlappedResult(reader, &op, &count, FALSE) && count == 3 && !memcmp(data, "abc", 3), "read result");
    CloseHandle(writer);
    check(!ReadFile(reader, data, sizeof(data), NULL, &op) &&
          (GetLastError() == ERROR_BROKEN_PIPE || GetLastError() == ERROR_PIPE_NOT_CONNECTED), "pipe EOF");
    CloseHandle(reader);

    reader = create_reader(name, 1);
    check(!ConnectNamedPipe(reader, &op) && GetLastError() == ERROR_IO_PENDING, "pending ConnectNamedPipe");
    writer = open_writer(name);
    check(WaitForSingleObject(op.hEvent, 5000) == WAIT_OBJECT_0, "connection event");
    check(GetOverlappedResult(reader, &op, &count, FALSE), "connection result");
    CloseHandle(writer);
    CloseHandle(reader);
    CloseHandle(cancelled.hEvent);
    CloseHandle(op.hEvent);
    fprintf(log_file, "overlapped named pipe: ok\n");
    fclose(log_file);
    return 0;
}
