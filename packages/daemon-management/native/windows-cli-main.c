#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include "windows-cli-launcher.h"
#include "windows-cli-home-resolve.h"
#include <wchar.h>

int wmain(int argc, WCHAR **argv) {
  /* Root flags take no values. Unknown flags remain the CLI parser's errors. */
  int command = 1;
  while (command < argc && (!wcscmp(argv[command], L"--") || !wcscmp(argv[command], L"--version") ||
      !wcscmp(argv[command], L"-v") || !wcscmp(argv[command], L"--help") || !wcscmp(argv[command], L"-h"))) ++command;
  BOOL serving = command < argc && !wcscmp(argv[command], L"serve");
  return (int)magnitude_cli_run(magnitude_cli_resolve_executable, argc, argv, serving);
}
