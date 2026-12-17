#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include "windows-cli-home-resolve.h"
#include <stdio.h>
#include <wchar.h>

static void require(BOOL condition, const char *message) {
  if (!condition) {
    fprintf(stderr, "%s (Windows error %lu)\n", message, GetLastError());
    ExitProcess(1);
  }
}

static void write_utf8_file(const WCHAR *path, const char *text) {
  HANDLE file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  require(file != INVALID_HANDLE_VALUE, "create file");
  DWORD written = 0;
  DWORD length = (DWORD)strlen(text);
  require(WriteFile(file, text, length, &written, NULL) && written == length, "write file");
  CloseHandle(file);
}

int wmain(void) {
  WCHAR root[MAX_PATH];
  require(GetTempPathW(MAX_PATH, root) != 0, "temp path");
  WCHAR home[MAX_PATH];
  require(swprintf(home, MAX_PATH, L"%lsmagnitude-home-resolve-%lu", root, GetCurrentProcessId()) > 0, "home path");
  require(CreateDirectoryW(home, NULL) || GetLastError() == ERROR_ALREADY_EXISTS, "create home");
  WCHAR cli[MAX_PATH], version[MAX_PATH];
  require(swprintf(cli, MAX_PATH, L"%ls\\cli", home) > 0, "cli path");
  require(CreateDirectoryW(cli, NULL) || GetLastError() == ERROR_ALREADY_EXISTS, "create cli");
  require(swprintf(version, MAX_PATH, L"%ls\\1.2.3", cli) > 0, "version path");
  require(CreateDirectoryW(version, NULL) || GetLastError() == ERROR_ALREADY_EXISTS, "create version");

  WCHAR executable[MAX_PATH];
  require(swprintf(executable, MAX_PATH, L"%ls\\magnitude.exe", version) > 0, "executable path");
  write_utf8_file(executable, "fixture");

  WCHAR pointer[MAX_PATH];
  require(swprintf(pointer, MAX_PATH, L"%ls\\current", cli) > 0, "current path");
  write_utf8_file(pointer, "1.2.3\n");

  WCHAR resolved[32768];
  require(magnitude_cli_resolve_from_home(home, resolved), "resolve from MAGNITUDE_HOME layout");
  require(!_wcsicmp(resolved, executable), "resolved executable matches version folder");

  WCHAR missing[MAX_PATH];
  require(swprintf(missing, MAX_PATH, L"%ls\\missing", root) > 0, "missing home");
  require(!magnitude_cli_resolve_from_home(missing, resolved), "missing home fails");

  /* Launcher config file beside this test binary (same GetModuleFileName directory). */
  WCHAR module[MAX_PATH];
  require(GetModuleFileNameW(NULL, module, MAX_PATH) != 0, "module path");
  WCHAR *slash = wcsrchr(module, L'\\');
  require(slash != NULL, "module directory");
  slash[1] = 0;
  WCHAR home_file[MAX_PATH];
  require(swprintf(home_file, MAX_PATH, L"%lsmagnitude-home", module) > 0, "home file path");
  char home_utf8[MAX_PATH * 4];
  require(WideCharToMultiByte(CP_UTF8, 0, home, -1, home_utf8, (int)sizeof(home_utf8), NULL, NULL) > 0, "home utf8");
  write_utf8_file(home_file, home_utf8);

  SetEnvironmentVariableW(L"MAGNITUDE_HOME", NULL);
  require(magnitude_cli_resolve_executable(resolved), "resolve via magnitude-home config file");
  require(!_wcsicmp(resolved, executable), "config file points at the portable CLI");

  DeleteFileW(home_file);
  DeleteFileW(executable);
  DeleteFileW(pointer);
  RemoveDirectoryW(version);
  RemoveDirectoryW(cli);
  RemoveDirectoryW(home);
  return 0;
}
