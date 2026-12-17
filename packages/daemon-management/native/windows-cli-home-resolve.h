#ifndef MAGNITUDE_WINDOWS_CLI_HOME_RESOLVE_H
#define MAGNITUDE_WINDOWS_CLI_HOME_RESOLVE_H

#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

#ifdef __cplusplus
extern "C" {
#endif

/* <home>\cli\current -> <home>\cli\<version>\magnitude.exe */
BOOL magnitude_cli_resolve_from_home(const WCHAR *home, WCHAR *executable);

/*
 * Resolve without the registry: MAGNITUDE_HOME, then a magnitude-home file beside this
 * launcher (one line: absolute home path), then %USERPROFILE%\.magnitude\cli\current.
 */
BOOL magnitude_cli_resolve_executable(WCHAR *executable);

#ifdef __cplusplus
}
#endif

#endif
