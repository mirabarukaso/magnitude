#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include "windows-cli-home-resolve.h"
#include <shlobj.h>
#include <stdio.h>
#include <wchar.h>

static BOOL version_from_pointer(const WCHAR *pointer, char *version, size_t version_size) {
  HANDLE file = CreateFileW(pointer, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL);
  DWORD read = 0;
  if (file == INVALID_HANDLE_VALUE) return FALSE;
  if (!ReadFile(file, version, (DWORD)(version_size - 1), &read, NULL)) {
    CloseHandle(file);
    return FALSE;
  }
  CloseHandle(file);
  while (read && (version[read - 1] == '\n' || version[read - 1] == '\r' || version[read - 1] == ' ')) --read;
  version[read] = 0;
  BOOL valid = read > 0 && version[0] != '.';
  for (DWORD index = 0; valid && index < read; ++index) {
    char c = version[index];
    valid = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '.' || c == '+' || c == '-';
  }
  return valid;
}

static void trim_trailing_separators(WCHAR *path, DWORD *length) {
  while (*length > 0 && (path[*length - 1] == L'\\' || path[*length - 1] == L'/')) {
    path[--(*length)] = 0;
  }
}

static BOOL is_drive_absolute(const WCHAR *path, DWORD length) {
  return length >= 3 && path[1] == L':' && (path[2] == L'\\' || path[2] == L'/');
}

static BOOL executable_exists(const WCHAR *executable) {
  DWORD attributes = GetFileAttributesW(executable);
  return attributes != INVALID_FILE_ATTRIBUTES && !(attributes & FILE_ATTRIBUTE_DIRECTORY);
}

BOOL magnitude_cli_resolve_from_home(const WCHAR *home, WCHAR *executable) {
  WCHAR pointer[32768];
  int length = swprintf(pointer, 32768, L"%ls\\cli\\current", home);
  if (length <= 0 || length >= 32768) return FALSE;

  /* Directory / junction / symlink at cli\\current (portable convenience layout). */
  DWORD attributes = GetFileAttributesW(pointer);
  if (attributes != INVALID_FILE_ATTRIBUTES && (attributes & FILE_ATTRIBUTE_DIRECTORY)) {
    length = swprintf(executable, 32768, L"%ls\\magnitude.exe", pointer);
    return length > 0 && length < 32768 && executable_exists(executable);
  }

  /* Official Windows layout: cli\\current is a one-line version file. */
  char version[128];
  if (!version_from_pointer(pointer, version, sizeof(version))) return FALSE;
  length = swprintf(executable, 32768, L"%ls\\cli\\%hs\\magnitude.exe", home, version);
  return length > 0 && length < 32768 && executable_exists(executable);
}

static BOOL resolve_from_home_text(const WCHAR *home_text, WCHAR *executable) {
  WCHAR home[32768];
  size_t source = 0;
  DWORD length = 0;
  while (home_text[source] && (home_text[source] == L' ' || home_text[source] == L'\t')) ++source;
  while (home_text[source] && home_text[source] != L'\r' && home_text[source] != L'\n' && length + 1 < 32768) {
    home[length++] = home_text[source++];
  }
  home[length] = 0;
  trim_trailing_separators(home, &length);
  if (!is_drive_absolute(home, length)) return FALSE;
  return magnitude_cli_resolve_from_home(home, executable);
}

static BOOL resolve_from_launcher_home_file(WCHAR *executable) {
  WCHAR module[32768];
  DWORD module_length = GetModuleFileNameW(NULL, module, 32768);
  if (module_length == 0 || module_length >= 32768) return FALSE;
  WCHAR *slash = wcsrchr(module, L'\\');
  if (!slash) slash = wcsrchr(module, L'/');
  if (!slash) return FALSE;
  slash[1] = 0;
  WCHAR pointer[32768];
  int length = swprintf(pointer, 32768, L"%lsmagnitude-home", module);
  if (length <= 0 || length >= 32768) return FALSE;
  HANDLE file = CreateFileW(pointer, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL);
  if (file == INVALID_HANDLE_VALUE) return FALSE;
  char text[32768];
  DWORD read = 0;
  BOOL ok = ReadFile(file, text, sizeof(text) - 1, &read, NULL);
  CloseHandle(file);
  if (!ok || read == 0) return FALSE;
  text[read] = 0;
  WCHAR home_text[32768];
  if (MultiByteToWideChar(CP_UTF8, 0, text, -1, home_text, 32768) <= 0) {
    if (MultiByteToWideChar(CP_ACP, 0, text, -1, home_text, 32768) <= 0) return FALSE;
  }
  return resolve_from_home_text(home_text, executable);
}

BOOL magnitude_cli_resolve_executable(WCHAR *executable) {
  WCHAR home[32768];
  DWORD home_length = GetEnvironmentVariableW(L"MAGNITUDE_HOME", home, 32768);
  if (home_length > 0 && home_length < 32768) {
    /* Fail closed: when MAGNITUDE_HOME is set, never fall back to the profile tree. */
    trim_trailing_separators(home, &home_length);
    return is_drive_absolute(home, home_length) && magnitude_cli_resolve_from_home(home, executable);
  }

  if (resolve_from_launcher_home_file(executable)) return TRUE;

  PWSTR profile = NULL;
  if (FAILED(SHGetKnownFolderPath(&FOLDERID_Profile, KF_FLAG_DEFAULT, NULL, &profile))) {
    CoTaskMemFree(profile);
    return FALSE;
  }
  WCHAR pointer[32768];
  int length = swprintf(pointer, 32768, L"%ls\\.magnitude\\cli\\current", profile);
  BOOL found = FALSE;
  if (length > 0 && length < 32768) {
    char version[128];
    if (version_from_pointer(pointer, version, sizeof(version))) {
      length = swprintf(executable, 32768, L"%ls\\.magnitude\\cli\\%hs\\magnitude.exe", profile, version);
      found = length > 0 && length < 32768 && executable_exists(executable);
    }
  }
  CoTaskMemFree(profile);
  return found;
}
