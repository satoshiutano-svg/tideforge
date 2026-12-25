// Tideforge tiny binary host: embedded QuickJS + portable native shims.
// Builds on Linux (x64/arm64, static), macOS (universal) and Windows (MinGW-w64).
// The JS app (native/prelude.js + bundled CLI) is embedded as tideforge_app_js[]
// by scripts/build-tiny.mjs; no Node or Bun is needed at runtime.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <stdint.h>
#include <errno.h>
#include <zlib.h>

#include "quickjs.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <io.h>
#include <fcntl.h>
#include <direct.h>
#include <sys/stat.h>
#else
#include <unistd.h>
#include <fcntl.h>
#include <dirent.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <signal.h>
#include <limits.h>
#ifdef __APPLE__
#include <crt_externs.h>
#include <mach-o/dyld.h>
#define TF_ENVIRON (*_NSGetEnviron())
#else
extern char **environ;
#define TF_ENVIRON environ
#endif
#endif

#if defined(_WIN32)
#define TF_PLATFORM "win32"
#elif defined(__APPLE__)
#define TF_PLATFORM "darwin"
#else
#define TF_PLATFORM "linux"
#endif
#if defined(__aarch64__) || defined(__arm64__) || defined(_M_ARM64)
#define TF_ARCH "arm64"
#else
#define TF_ARCH "x64"
#endif

extern const unsigned char tideforge_app_js[];
extern const unsigned int tideforge_app_js_len;

static JSContext *g_ctx = NULL;
static int g_stdin_active = 0;
static void print_exception(JSContext *ctx);

// ---------------------------------------------------------------------------
// Portable filesystem helpers (UTF-8 paths; Windows converts to UTF-16)
// ---------------------------------------------------------------------------

#ifdef _WIN32
static wchar_t *u8_to_wide(const char *s, int convert_slashes) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
  if (n <= 0) return NULL;
  wchar_t *w = (wchar_t *)malloc((size_t)n * sizeof(wchar_t));
  if (!w) return NULL;
  if (MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n) <= 0) { free(w); return NULL; }
  if (convert_slashes) {
    for (wchar_t *p = w; *p; p++) if (*p == L'/') *p = L'\\';
  }
  return w;
}

static char *wide_to_u8(const wchar_t *w) {
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
  if (n <= 0) return NULL;
  char *s = (char *)malloc((size_t)n);
  if (!s) return NULL;
  if (WideCharToMultiByte(CP_UTF8, 0, w, -1, s, n, NULL, NULL) <= 0) { free(s); return NULL; }
  return s;
}

static void slashes_inplace(char *s) {
  for (char *p = s; *p; p++) if (*p == '\\') *p = '/';
}

static FILE *tf_fopen_utf8(const char *path, const char *mode) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return NULL;
  wchar_t wmode[8];
  if (MultiByteToWideChar(CP_UTF8, 0, mode, -1, wmode, 8) <= 0) { free(wp); return NULL; }
  FILE *f = _wfopen(wp, wmode);
  free(wp);
  return f;
}

static int tf_exists(const char *path) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return 0;
  DWORD a = GetFileAttributesW(wp);
  free(wp);
  return a != INVALID_FILE_ATTRIBUTES;
}

static int tf_stat(const char *path, int *is_dir, int *is_file, double *size) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return -1;
  WIN32_FILE_ATTRIBUTE_DATA data;
  if (!GetFileAttributesExW(wp, GetFileExInfoStandard, &data)) {
    free(wp);
    return -1;
  }
  free(wp);
  *is_dir = (data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
  *is_file = !*is_dir;
  LARGE_INTEGER li;
  li.HighPart = (LONG)data.nFileSizeHigh;
  li.LowPart = data.nFileSizeLow;
  *size = (double)li.QuadPart;
  return 0;
}

static int tf_mkdir_p(const char *path) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return -1;
  size_t len = wcslen(wp);
  while (len > 3 && wp[len - 1] == L'\\') wp[--len] = 0;
  size_t start = 0;
  int is_unc = 0;
  if (len >= 2 && wp[0] == L'\\' && wp[1] == L'\\') {
    is_unc = 1;
    size_t k = 2;
    while (k < len && wp[k] != L'\\') k++;
    if (k < len) { k++; while (k < len && wp[k] != L'\\') k++; start = k; }
  } else if (len >= 2 && wp[1] == L':') {
    start = 2;
  }
  for (size_t i = start; i < len; i++) {
    if (wp[i] == L'\\') {
      if (i == 0 || (i == 2 && wp[1] == L':')) continue;
      if (is_unc && i == start) continue;
      wp[i] = 0;
      if (!CreateDirectoryW(wp, NULL)) {
        DWORD e = GetLastError();
        if (e != ERROR_ALREADY_EXISTS) { free(wp); SetLastError(e); return -1; }
      }
      wp[i] = L'\\';
    }
  }
  if (!CreateDirectoryW(wp, NULL)) {
    DWORD e = GetLastError();
    if (e != ERROR_ALREADY_EXISTS) { free(wp); SetLastError(e); return -1; }
  }
  free(wp);
  return 0;
}

static int tf_rm_rf(const char *path) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return -1;
  DWORD attr = GetFileAttributesW(wp);
  if (attr == INVALID_FILE_ATTRIBUTES) {
    DWORD e = GetLastError();
    free(wp);
    if (e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND) return 0;
    SetLastError(e);
    return -1;
  }
  if (attr & FILE_ATTRIBUTE_DIRECTORY) {
    size_t len = wcslen(wp);
    wchar_t *pat = (wchar_t *)malloc((len + 3) * sizeof(wchar_t));
    if (!pat) { free(wp); return -1; }
    wcscpy(pat, wp);
    wcscat(pat, L"\\*");
    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW(pat, &fd);
    int rc = 0;
    if (h != INVALID_HANDLE_VALUE) {
      do {
        if (!wcscmp(fd.cFileName, L".") || !wcscmp(fd.cFileName, L"..")) continue;
        size_t clen = len + 1 + wcslen(fd.cFileName);
        wchar_t *child = (wchar_t *)malloc((clen + 1) * sizeof(wchar_t));
        if (!child) { rc = -1; break; }
        wcscpy(child, wp);
        wcscat(child, L"\\");
        wcscat(child, fd.cFileName);
        char *child_u8 = wide_to_u8(child);
        free(child);
        if (!child_u8 || tf_rm_rf(child_u8) != 0) { free(child_u8); rc = -1; break; }
        free(child_u8);
      } while (FindNextFileW(h, &fd));
      FindClose(h);
      if (rc != 0) SetLastError(GetLastError());
    } else {
      DWORD e = GetLastError();
      if (e != ERROR_FILE_NOT_FOUND) rc = -1;
    }
    free(pat);
    if (rc == 0) {
      if (!RemoveDirectoryW(wp)) {
        DWORD e = GetLastError();
        if (e != ERROR_FILE_NOT_FOUND && e != ERROR_PATH_NOT_FOUND) rc = -1;
      }
    }
    free(wp);
    return rc;
  }
  if (attr & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(wp, FILE_ATTRIBUTE_NORMAL);
  BOOL ok = DeleteFileW(wp);
  if (!ok) {
    DWORD e = GetLastError();
    free(wp);
    if (e == ERROR_FILE_NOT_FOUND) return 0;
    SetLastError(e);
    return -1;
  }
  free(wp);
  return 0;
}

static char **tf_list_dir(const char *path, size_t *count) {
  wchar_t *wp = u8_to_wide(path, 1);
  if (!wp) return NULL;
  size_t len = wcslen(wp);
  wchar_t *pat = (wchar_t *)malloc((len + 3) * sizeof(wchar_t));
  if (!pat) { free(wp); return NULL; }
  wcscpy(pat, wp);
  wcscat(pat, L"\\*");
  free(wp);
  WIN32_FIND_DATAW fd;
  HANDLE h = FindFirstFileW(pat, &fd);
  free(pat);
  if (h == INVALID_HANDLE_VALUE) return NULL;
  size_t cap = 16, n = 0;
  char **list = (char **)malloc(cap * sizeof(char *));
  if (!list) { FindClose(h); return NULL; }
  do {
    if (!wcscmp(fd.cFileName, L".") || !wcscmp(fd.cFileName, L"..")) continue;
    if (n == cap) {
      cap *= 2;
      char **nl = (char **)realloc(list, cap * sizeof(char *));
      if (!nl) break;
      list = nl;
    }
    char *name = wide_to_u8(fd.cFileName);
    if (!name) break;
    list[n++] = name;
  } while (FindNextFileW(h, &fd));
  FindClose(h);
  *count = n;
  return list;
}

static int tf_mkdtemp(const char *prefix, char *out, size_t outsz) {
  static const char chars[] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  static unsigned long seed = 0;
  if (!seed) seed = (unsigned long)GetTickCount64() ^ (unsigned long)(uintptr_t)&seed;
  size_t plen = strlen(prefix);
  if (plen + 7 >= outsz) return -1;
  memcpy(out, prefix, plen);
  for (int attempt = 0; attempt < 200; attempt++) {
    for (int i = 0; i < 6; i++) {
      seed = seed * 1103515245u + 12345u;
      out[plen + i] = chars[(seed >> 16) % 62];
    }
    out[plen + 6] = 0;
    wchar_t *wp = u8_to_wide(out, 1);
    if (!wp) return -1;
    BOOL ok = CreateDirectoryW(wp, NULL);
    DWORD e = GetLastError();
    free(wp);
    if (ok) return 0;
    if (e != ERROR_ALREADY_EXISTS) return -1;
  }
  return -1;
}

static int tf_getcwd(char *out, size_t outsz) {
  wchar_t wbuf[4096];
  DWORD n = GetCurrentDirectoryW(4096, wbuf);
  if (n == 0 || n >= 4096) return -1;
  char *u8 = wide_to_u8(wbuf);
  if (!u8) return -1;
  slashes_inplace(u8);
  if (strlen(u8) >= outsz) { free(u8); return -1; }
  strcpy(out, u8);
  free(u8);
  return 0;
}

static char *tf_getenv_dup(const char *name) {
  wchar_t *wn = u8_to_wide(name, 0);
  if (!wn) return NULL;
  DWORD n = GetEnvironmentVariableW(wn, NULL, 0);
  if (n == 0) { free(wn); return NULL; }
  wchar_t *wv = (wchar_t *)malloc((size_t)n * sizeof(wchar_t));
  if (!wv) { free(wn); return NULL; }
  DWORD got = GetEnvironmentVariableW(wn, wv, n);
  free(wn);
  if (got == 0 || got >= n) { free(wv); return NULL; }
  char *u8 = wide_to_u8(wv);
  free(wv);
  return u8;
}

static int tf_setenv(const char *name, const char *val) {
  wchar_t *wn = u8_to_wide(name, 0), *wv = u8_to_wide(val, 0);
  if (!wn || !wv) { free(wn); free(wv); return -1; }
  BOOL ok = SetEnvironmentVariableW(wn, wv);
  free(wn);
  free(wv);
  return ok ? 0 : -1;
}

static int tf_unsetenv(const char *name) {
  wchar_t *wn = u8_to_wide(name, 0);
  if (!wn) return -1;
  BOOL ok = SetEnvironmentVariableW(wn, NULL);
  free(wn);
  return ok ? 0 : -1;
}

#else

static void slashes_inplace(char *s) { (void)s; }

static FILE *tf_fopen_utf8(const char *path, const char *mode) {
  return fopen(path, mode);
}

static int tf_exists(const char *path) {
  struct stat st;
  return stat(path, &st) == 0;
}

static int tf_stat(const char *path, int *is_dir, int *is_file, double *size) {
  struct stat st;
  if (stat(path, &st) != 0) return -1;
  *is_dir = S_ISDIR(st.st_mode);
  *is_file = S_ISREG(st.st_mode);
  *size = (double)st.st_size;
  return 0;
}

static int tf_mkdir_p(const char *path) {
  char tmp[4096];
  size_t len = strlen(path);
  if (len == 0 || len >= sizeof(tmp)) { errno = ENAMETOOLONG; return -1; }
  memcpy(tmp, path, len + 1);
  while (len > 1 && tmp[len - 1] == '/') tmp[--len] = 0;
  for (char *p = tmp + 1; *p; p++) {
    if (*p == '/') {
      *p = 0;
      if (mkdir(tmp, 0777) != 0 && errno != EEXIST) return -1;
      *p = '/';
    }
  }
  if (mkdir(tmp, 0777) != 0 && errno != EEXIST) return -1;
  return 0;
}

static int tf_rm_rf(const char *path) {
  struct stat st;
  if (lstat(path, &st) != 0) {
    if (errno == ENOENT) return 0;
    return -1;
  }
  if (S_ISDIR(st.st_mode)) {
    DIR *d = opendir(path);
    if (!d) return -1;
    struct dirent *e;
    int rc = 0;
    while ((e = readdir(d)) != NULL) {
      if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
      char child[4096];
      if (snprintf(child, sizeof(child), "%s/%s", path, e->d_name) >= (int)sizeof(child)) {
        rc = -1;
        errno = ENAMETOOLONG;
        break;
      }
      if (tf_rm_rf(child) != 0) { rc = -1; break; }
    }
    closedir(d);
    if (rc != 0) return rc;
    return rmdir(path);
  }
  if (unlink(path) != 0 && errno != ENOENT) return -1;
  return 0;
}

static char **tf_list_dir(const char *path, size_t *count) {
  DIR *d = opendir(path);
  if (!d) return NULL;
  size_t cap = 16, n = 0;
  char **list = (char **)malloc(cap * sizeof(char *));
  if (!list) { closedir(d); return NULL; }
  struct dirent *e;
  while ((e = readdir(d)) != NULL) {
    if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
    if (n == cap) {
      cap *= 2;
      char **nl = (char **)realloc(list, cap * sizeof(char *));
      if (!nl) break;
      list = nl;
    }
    list[n] = strdup(e->d_name);
    if (!list[n]) break;
    n++;
  }
  closedir(d);
  *count = n;
  return list;
}

static int tf_mkdtemp(const char *prefix, char *out, size_t outsz) {
  size_t len = strlen(prefix);
  if (len + 7 >= outsz) { errno = ENAMETOOLONG; return -1; }
  memcpy(out, prefix, len);
  memcpy(out + len, "XXXXXX", 7);
  if (!mkdtemp(out)) return -1;
  return 0;
}

static int tf_getcwd(char *out, size_t outsz) {
  return getcwd(out, outsz) ? 0 : -1;
}

static char *tf_getenv_dup(const char *name) {
  const char *v = getenv(name);
  return v ? strdup(v) : NULL;
}

static int tf_setenv(const char *name, const char *val) {
  return setenv(name, val, 1);
}

static int tf_unsetenv(const char *name) {
  return unsetenv(name);
}

#endif

static void free_string_list(char **list, size_t n) {
  if (!list) return;
  for (size_t i = 0; i < n; i++) free(list[i]);
  free(list);
}

static JSValue throw_io(JSContext *ctx, const char *what, const char *path) {
#ifdef _WIN32
  DWORD e = GetLastError();
  if (e != 0) return JS_ThrowTypeError(ctx, "%s: error %lu '%s'", what, (unsigned long)e, path ? path : "");
#endif
  return JS_ThrowTypeError(ctx, "%s: %s '%s'", what, strerror(errno), path ? path : "");
}

static JSValue throw_io_code(JSContext *ctx, const char *what, const char *path, int code) {
#ifdef _WIN32
  if (code != 0) return JS_ThrowTypeError(ctx, "%s: error %d '%s'", what, code, path ? path : "");
#endif
  return JS_ThrowTypeError(ctx, "%s: %s '%s'", what, strerror(errno), path ? path : "");
}

// ---------------------------------------------------------------------------
// File natives
// ---------------------------------------------------------------------------

static JSValue js_read_file(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "readFile: missing path");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
  FILE *f = tf_fopen_utf8(path, "rb");
  if (!f) {
    JSValue e = throw_io(ctx, "open", path);
    JS_FreeCString(ctx, path);
    return e;
  }
  long size = -1;
  if (fseek(f, 0, SEEK_END) == 0) size = ftell(f);
  if (size < 0) size = 0;
  rewind(f);
  uint8_t *buf = (uint8_t *)malloc(size > 0 ? (size_t)size : 1);
  if (!buf) {
    fclose(f);
    JS_FreeCString(ctx, path);
    return JS_ThrowInternalError(ctx, "out of memory");
  }
  size_t n = fread(buf, 1, (size_t)size, f);
  fclose(f);
  JS_FreeCString(ctx, path);
  JSValue res = JS_NewArrayBufferCopy(ctx, buf, n);
  free(buf);
  return res;
}

static JSValue js_write_file(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 2) return JS_ThrowTypeError(ctx, "writeFile: missing args");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
  size_t size = 0;
  uint8_t *data = JS_GetArrayBuffer(ctx, &size, argv[1]);
  if (!data) { JS_FreeCString(ctx, path); return JS_EXCEPTION; }
  FILE *f = tf_fopen_utf8(path, "wb");
  if (!f) {
    JSValue e = throw_io(ctx, "open", path);
    JS_FreeCString(ctx, path);
    return e;
  }
  size_t written = size > 0 ? fwrite(data, 1, size, f) : 0;
  int closeErr = fclose(f);
  if (written != size || closeErr != 0) {
    JSValue e = throw_io(ctx, "write", path);
    JS_FreeCString(ctx, path);
    return e;
  }
  JS_FreeCString(ctx, path);
  return JS_UNDEFINED;
}

static JSValue js_exists(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_FALSE;
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
  int ok = tf_exists(path);
  JS_FreeCString(ctx, path);
  return JS_NewBool(ctx, ok);
}

static JSValue js_mkdir(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "mkdir: missing path");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
#ifdef _WIN32
  SetLastError(0);
#endif
  int rc = tf_mkdir_p(path);
  JSValue res = rc == 0 ? JS_UNDEFINED : throw_io(ctx, "mkdir", path);
  JS_FreeCString(ctx, path);
  return res;
}

static JSValue js_rmrf(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "rmrf: missing path");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
#ifdef _WIN32
  SetLastError(0);
#endif
  int rc = tf_rm_rf(path);
  JSValue res = rc == 0 ? JS_UNDEFINED : throw_io(ctx, "rm", path);
  JS_FreeCString(ctx, path);
  return res;
}

static JSValue js_readdir(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "readdir: missing path");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
#ifdef _WIN32
  SetLastError(0);
#endif
  size_t count = 0;
  char **list = tf_list_dir(path, &count);
  if (!list) {
    JSValue e = throw_io(ctx, "opendir", path);
    JS_FreeCString(ctx, path);
    return e;
  }
  JS_FreeCString(ctx, path);
  JSValue arr = JS_NewArray(ctx);
  for (size_t i = 0; i < count; i++) {
    JS_SetPropertyUint32(ctx, arr, (uint32_t)i, JS_NewString(ctx, list[i]));
  }
  free_string_list(list, count);
  return arr;
}

static JSValue js_stat(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "stat: missing path");
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
  int is_dir = 0, is_file = 0;
  double size = 0;
#ifdef _WIN32
  SetLastError(0);
#endif
  int rc = tf_stat(path, &is_dir, &is_file, &size);
  if (rc != 0) {
    JSValue e = throw_io(ctx, "stat", path);
    JS_FreeCString(ctx, path);
    return e;
  }
  JS_FreeCString(ctx, path);
  JSValue obj = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, obj, "isDir", JS_NewBool(ctx, is_dir));
  JS_SetPropertyStr(ctx, obj, "isFile", JS_NewBool(ctx, is_file));
  JS_SetPropertyStr(ctx, obj, "size", JS_NewFloat64(ctx, size));
  return obj;
}

static JSValue js_mkdtemp(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "mkdtemp: missing prefix");
  const char *prefix = JS_ToCString(ctx, argv[0]);
  if (!prefix) return JS_EXCEPTION;
  char out[4096];
#ifdef _WIN32
  SetLastError(0);
#endif
  int rc = tf_mkdtemp(prefix, out, sizeof(out));
  if (rc != 0) {
    JSValue e = throw_io(ctx, "mkdtemp", prefix);
    JS_FreeCString(ctx, prefix);
    return e;
  }
  JS_FreeCString(ctx, prefix);
  return JS_NewString(ctx, out);
}

static JSValue js_cwd(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val; (void)argc; (void)argv;
  char buf[4096];
  if (tf_getcwd(buf, sizeof(buf)) != 0) return throw_io(ctx, "getcwd", "");
  return JS_NewString(ctx, buf);
}

static JSValue js_getenv(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_NULL;
  const char *name = JS_ToCString(ctx, argv[0]);
  if (!name) return JS_EXCEPTION;
  char *v = tf_getenv_dup(name);
  JS_FreeCString(ctx, name);
  if (!v) return JS_NULL;
  JSValue res = JS_NewString(ctx, v);
  free(v);
  return res;
}

static JSValue js_setenv(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 2) return JS_UNDEFINED;
  const char *name = JS_ToCString(ctx, argv[0]);
  if (!name) return JS_EXCEPTION;
  const char *val = JS_ToCString(ctx, argv[1]);
  if (!val) { JS_FreeCString(ctx, name); return JS_EXCEPTION; }
  tf_setenv(name, val);
  JS_FreeCString(ctx, name);
  JS_FreeCString(ctx, val);
  return JS_UNDEFINED;
}

static JSValue js_unsetenv(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_UNDEFINED;
  const char *name = JS_ToCString(ctx, argv[0]);
  if (!name) return JS_EXCEPTION;
  tf_unsetenv(name);
  JS_FreeCString(ctx, name);
  return JS_UNDEFINED;
}

static JSValue js_environ(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val; (void)argc; (void)argv;
  JSValue arr = JS_NewArray(ctx);
  uint32_t n = 0;
#ifdef _WIN32
  LPWCH env = GetEnvironmentStringsW();
  if (env) {
    LPWCH p = env;
    while (*p) {
      size_t len = wcslen(p);
      if (p[0] != L'=') {
        const wchar_t *eq = wcschr(p, L'=');
        if (eq) {
          size_t nl = (size_t)(eq - p);
          wchar_t *name = (wchar_t *)malloc((nl + 1) * sizeof(wchar_t));
          if (name) {
            wmemcpy(name, p, nl);
            name[nl] = 0;
            char *u8 = wide_to_u8(name);
            free(name);
            if (u8) {
              JS_SetPropertyUint32(ctx, arr, n++, JS_NewString(ctx, u8));
              free(u8);
            }
          }
        }
      }
      p += len + 1;
    }
    FreeEnvironmentStringsW(env);
  }
#else
  for (char **e = TF_ENVIRON; e && *e; e++) {
    const char *eq = strchr(*e, '=');
    if (!eq) continue;
    size_t len = (size_t)(eq - *e);
    char name[512];
    if (len >= sizeof(name)) continue;
    memcpy(name, *e, len);
    name[len] = 0;
    JS_SetPropertyUint32(ctx, arr, n++, JS_NewString(ctx, name));
  }
#endif
  return arr;
}

// ---------------------------------------------------------------------------
// stdio / time / parallelism / utf8 / sha256 / deflate
// ---------------------------------------------------------------------------

static JSValue js_write_out(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_UNDEFINED;
  size_t len;
  const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
  if (!s) return JS_EXCEPTION;
  fwrite(s, 1, len, stdout);
  JS_FreeCString(ctx, s);
  return JS_UNDEFINED;
}

static JSValue js_write_err(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_UNDEFINED;
  size_t len;
  const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
  if (!s) return JS_EXCEPTION;
  fwrite(s, 1, len, stderr);
  JS_FreeCString(ctx, s);
  return JS_UNDEFINED;
}

static JSValue js_utf8_encode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_NewArrayBufferCopy(ctx, (const uint8_t *)"", 0);
  size_t len = 0;
  const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
  if (!s) return JS_EXCEPTION;
  JSValue res = JS_NewArrayBufferCopy(ctx, (const uint8_t *)s, len);
  JS_FreeCString(ctx, s);
  return res;
}

static JSValue js_utf8_decode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_NewString(ctx, "");
  size_t len = 0;
  uint8_t *data = JS_GetArrayBuffer(ctx, &len, argv[0]);
  if (!data) return JS_EXCEPTION;
  return JS_NewStringLen(ctx, (const char *)data, len);
}

static JSValue js_utf8_byte_length(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_NewInt32(ctx, 0);
  size_t len = 0;
  const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
  if (!s) return JS_EXCEPTION;
  JS_FreeCString(ctx, s);
  return JS_NewInt32(ctx, (int32_t)len);
}

static JSValue js_now(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val; (void)argc; (void)argv;
#ifdef _WIN32
  static LARGE_INTEGER freq = {0};
  LARGE_INTEGER counter;
  if (freq.QuadPart == 0) QueryPerformanceFrequency(&freq);
  QueryPerformanceCounter(&counter);
  return JS_NewFloat64(ctx, (double)counter.QuadPart * 1000.0 / (double)freq.QuadPart);
#else
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return JS_NewFloat64(ctx, (double)ts.tv_sec * 1000.0 + (double)ts.tv_nsec / 1000000.0);
#endif
}

static JSValue js_available_parallelism(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val; (void)argc; (void)argv;
#ifdef _WIN32
  DWORD n = GetActiveProcessorCount(ALL_PROCESSOR_GROUPS);
  if (n == 0) n = 1;
  return JS_NewInt32(ctx, (int32_t)n);
#else
  long n = sysconf(_SC_NPROCESSORS_ONLN);
  if (n < 1) n = 1;
  return JS_NewInt32(ctx, (int32_t)n);
#endif
}

typedef struct {
  uint32_t state[8];
  uint64_t bitlen;
  uint8_t data[64];
  size_t datalen;
} SHA256_CTX;

static const uint32_t SHA_K[64] = {
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
};

#define ROTR(a, b) (((a) >> (b)) | ((a) << (32 - (b))))
#define CH(x, y, z) (((x) & (y)) ^ (~(x) & (z)))
#define MAJ(x, y, z) (((x) & (y)) ^ ((x) & (z)) ^ ((y) & (z)))
#define EP0(x) (ROTR(x, 2) ^ ROTR(x, 13) ^ ROTR(x, 22))
#define EP1(x) (ROTR(x, 6) ^ ROTR(x, 11) ^ ROTR(x, 25))
#define SIG0(x) (ROTR(x, 7) ^ ROTR(x, 18) ^ ((x) >> 3))
#define SIG1(x) (ROTR(x, 17) ^ ROTR(x, 19) ^ ((x) >> 10))

static void sha256_transform(SHA256_CTX *ctx, const uint8_t data[64]) {
  uint32_t m[64];
  for (int i = 0, j = 0; i < 16; i++, j += 4) {
    m[i] = ((uint32_t)data[j] << 24) | ((uint32_t)data[j + 1] << 16) | ((uint32_t)data[j + 2] << 8) | (uint32_t)data[j + 3];
  }
  for (int i = 16; i < 64; i++) m[i] = SIG1(m[i - 2]) + m[i - 7] + SIG0(m[i - 15]) + m[i - 16];
  uint32_t a = ctx->state[0], b = ctx->state[1], c = ctx->state[2], d = ctx->state[3];
  uint32_t e = ctx->state[4], f = ctx->state[5], g = ctx->state[6], h = ctx->state[7];
  for (int i = 0; i < 64; i++) {
    uint32_t t1 = h + EP1(e) + CH(e, f, g) + SHA_K[i] + m[i];
    uint32_t t2 = EP0(a) + MAJ(a, b, c);
    h = g; g = f; f = e; e = d + t1;
    d = c; c = b; b = a; a = t1 + t2;
  }
  ctx->state[0] += a; ctx->state[1] += b; ctx->state[2] += c; ctx->state[3] += d;
  ctx->state[4] += e; ctx->state[5] += f; ctx->state[6] += g; ctx->state[7] += h;
}

static void sha256_init(SHA256_CTX *ctx) {
  ctx->datalen = 0;
  ctx->bitlen = 0;
  ctx->state[0] = 0x6a09e667; ctx->state[1] = 0xbb67ae85;
  ctx->state[2] = 0x3c6ef372; ctx->state[3] = 0xa54ff53a;
  ctx->state[4] = 0x510e527f; ctx->state[5] = 0x9b05688c;
  ctx->state[6] = 0x1f83d9ab; ctx->state[7] = 0x5be0cd19;
}

static void sha256_update(SHA256_CTX *ctx, const uint8_t *data, size_t len) {
  for (size_t i = 0; i < len; i++) {
    ctx->data[ctx->datalen++] = data[i];
    if (ctx->datalen == 64) {
      sha256_transform(ctx, ctx->data);
      ctx->bitlen += 512;
      ctx->datalen = 0;
    }
  }
}

static void sha256_final(SHA256_CTX *ctx, uint8_t hash[32]) {
  size_t i = ctx->datalen;
  ctx->bitlen += (uint64_t)ctx->datalen * 8;
  ctx->data[i++] = 0x80;
  if (i > 56) {
    while (i < 64) ctx->data[i++] = 0;
    sha256_transform(ctx, ctx->data);
    i = 0;
  }
  while (i < 56) ctx->data[i++] = 0;
  for (int j = 7; j >= 0; j--) ctx->data[i++] = (uint8_t)((ctx->bitlen >> (j * 8)) & 0xff);
  sha256_transform(ctx, ctx->data);
  for (int j = 0; j < 8; j++) {
    hash[j * 4] = (uint8_t)((ctx->state[j] >> 24) & 0xff);
    hash[j * 4 + 1] = (uint8_t)((ctx->state[j] >> 16) & 0xff);
    hash[j * 4 + 2] = (uint8_t)((ctx->state[j] >> 8) & 0xff);
    hash[j * 4 + 3] = (uint8_t)(ctx->state[j] & 0xff);
  }
}

static JSValue js_sha256(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "sha256: missing data");
  size_t len = 0;
  uint8_t *data = JS_GetArrayBuffer(ctx, &len, argv[0]);
  if (!data) return JS_EXCEPTION;
  SHA256_CTX s;
  sha256_init(&s);
  sha256_update(&s, data, len);
  uint8_t hash[32];
  sha256_final(&s, hash);
  static const char hex[] = "0123456789abcdef";
  char out[65];
  for (int i = 0; i < 32; i++) {
    out[i * 2] = hex[hash[i] >> 4];
    out[i * 2 + 1] = hex[hash[i] & 15];
  }
  out[64] = 0;
  return JS_NewString(ctx, out);
}

static JSValue js_deflate(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "deflate: missing data");
  size_t len = 0;
  uint8_t *data = JS_GetArrayBuffer(ctx, &len, argv[0]);
  if (!data) return JS_EXCEPTION;
  int level = 6;
  if (argc >= 2) {
    int32_t lv = 6;
    if (JS_ToInt32(ctx, &lv, argv[1]) == 0) level = lv;
  }
  uLong bound = compressBound((uLong)len);
  uint8_t *out = (uint8_t *)malloc(bound ? (size_t)bound : 1);
  if (!out) return JS_ThrowInternalError(ctx, "out of memory");
  uLongf outLen = bound;
  int rc = compress2(out, &outLen, data, (uLong)len, level);
  if (rc != Z_OK) {
    free(out);
    return JS_ThrowInternalError(ctx, "zlib compress2 failed: %d", rc);
  }
  JSValue res = JS_NewArrayBufferCopy(ctx, out, (size_t)outLen);
  free(out);
  return res;
}

static JSValue js_inflate(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 1) return JS_ThrowTypeError(ctx, "inflate: missing data");
  size_t len = 0;
  uint8_t *data = JS_GetArrayBuffer(ctx, &len, argv[0]);
  if (!data) return JS_EXCEPTION;
  const size_t maxOut = (size_t)512 * 1024 * 1024;
  size_t cap = len > (maxOut / 4) - 1024 ? maxOut : len * 4 + 1024;
  if (cap < 1024) cap = 1024;
  uint8_t *out = NULL;
  for (;;) {
    uint8_t *next = (uint8_t *)realloc(out, cap);
    if (!next) {
      free(out);
      return JS_ThrowInternalError(ctx, "inflate: out of memory");
    }
    out = next;
    uLongf outLen = (uLongf)cap;
    int rc = uncompress(out, &outLen, data, (uLong)len);
    if (rc == Z_OK) {
      JSValue res = JS_NewArrayBufferCopy(ctx, out, (size_t)outLen);
      free(out);
      return res;
    }
    if (rc != Z_BUF_ERROR || cap >= maxOut) {
      free(out);
      return JS_ThrowInternalError(ctx, "zlib uncompress failed: %d", rc);
    }
    cap = cap > maxOut / 2 ? maxOut : cap * 2;
  }
}

// ---------------------------------------------------------------------------
// Child processes (spawn) and stdin lines
// ---------------------------------------------------------------------------

typedef struct PendingChild {
#ifdef _WIN32
  HANDLE hProcess;
  DWORD pid;
#else
  pid_t pid;
#endif
  JSValue cb;
  struct PendingChild *next;
} PendingChild;

static PendingChild *g_children = NULL;

static void sleep_ms(int ms) {
#ifdef _WIN32
  Sleep((DWORD)ms);
#else
  struct timespec ts;
  ts.tv_sec = ms / 1000;
  ts.tv_nsec = (long)(ms % 1000) * 1000000L;
  nanosleep(&ts, NULL);
#endif
}

static const char *tf_value_strdup(JSContext *ctx, JSValueConst v) {
  const char *s = JS_ToCString(ctx, v);
  if (!s) return NULL;
  char *copy = strdup(s);
  JS_FreeCString(ctx, s);
  return copy;
}

#ifdef _WIN32
typedef struct {
  wchar_t *data;
  size_t len;
  size_t cap;
} WBuf;

static int wbuf_reserve(WBuf *b, size_t extra) {
  if (b->len + extra + 1 <= b->cap) return 0;
  size_t nc = b->cap ? b->cap * 2 : 256;
  while (nc < b->len + extra + 1) nc *= 2;
  wchar_t *nd = (wchar_t *)realloc(b->data, nc * sizeof(wchar_t));
  if (!nd) return -1;
  b->data = nd;
  b->cap = nc;
  return 0;
}

static int wbuf_putc(WBuf *b, wchar_t c) {
  if (wbuf_reserve(b, 1)) return -1;
  b->data[b->len++] = c;
  b->data[b->len] = 0;
  return 0;
}

static int wbuf_puts(WBuf *b, const wchar_t *s) {
  size_t n = wcslen(s);
  if (wbuf_reserve(b, n)) return -1;
  wmemcpy(b->data + b->len, s, n);
  b->len += n;
  b->data[b->len] = 0;
  return 0;
}

static int append_win_arg(WBuf *b, const wchar_t *arg) {
  int need_quote = (*arg == 0) || wcspbrk(arg, L" \t\n\v\"") != NULL;
  if (!need_quote) return wbuf_puts(b, arg);
  if (wbuf_putc(b, L'"')) return -1;
  for (const wchar_t *p = arg;; p++) {
    size_t backslashes = 0;
    while (*p == L'\\') { p++; backslashes++; }
    if (*p == L'"') {
      for (size_t i = 0; i < backslashes * 2 + 1; i++) if (wbuf_putc(b, L'\\')) return -1;
      if (wbuf_putc(b, L'"')) return -1;
    } else if (*p == 0) {
      for (size_t i = 0; i < backslashes * 2; i++) if (wbuf_putc(b, L'\\')) return -1;
      break;
    } else {
      for (size_t i = 0; i < backslashes; i++) if (wbuf_putc(b, L'\\')) return -1;
      if (wbuf_putc(b, *p)) return -1;
    }
  }
  return wbuf_putc(b, L'"');
}

static int cmp_wstr(const void *a, const void *b) {
  return _wcsicmp(*(const wchar_t *const *)a, *(const wchar_t *const *)b);
}
#endif

static JSValue js_spawn(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  if (argc < 3) return JS_ThrowTypeError(ctx, "spawn: missing args");
  char *cmd = (char *)tf_value_strdup(ctx, argv[0]);
  if (!cmd) return JS_EXCEPTION;

  uint32_t nargs = 0, envc = 0;
  if (JS_IsArray(ctx, argv[1]) > 0) {
    JSValue lv = JS_GetPropertyStr(ctx, argv[1], "length");
    JS_ToUint32(ctx, &nargs, lv);
    JS_FreeValue(ctx, lv);
  }
  if (JS_IsArray(ctx, argv[2]) > 0) {
    JSValue lv = JS_GetPropertyStr(ctx, argv[2], "length");
    JS_ToUint32(ctx, &envc, lv);
    JS_FreeValue(ctx, lv);
  }
  char **args = (char **)calloc((size_t)nargs + 2, sizeof(char *));
  char **envp = (char **)calloc((size_t)envc + 1, sizeof(char *));
  if (!args || !envp) {
    free(args); free(envp); free(cmd);
    return JS_ThrowInternalError(ctx, "out of memory");
  }
  args[0] = strdup(cmd);
  for (uint32_t i = 0; i < nargs; i++) {
    JSValue v = JS_GetPropertyUint32(ctx, argv[1], i);
    args[i + 1] = (char *)tf_value_strdup(ctx, v);
    JS_FreeValue(ctx, v);
  }
  for (uint32_t i = 0; i < envc; i++) {
    JSValue v = JS_GetPropertyUint32(ctx, argv[2], i);
    envp[i] = (char *)tf_value_strdup(ctx, v);
    JS_FreeValue(ctx, v);
  }
  JSValue cb = JS_UNDEFINED;
  if (argc >= 4 && JS_IsFunction(ctx, argv[3])) cb = JS_DupValue(ctx, argv[3]);

  int pid_result = -1;

#ifdef _WIN32
  wchar_t *wp_cmd = u8_to_wide(cmd, 1);
  WBuf cmdline = {0};
  int ok_build = wp_cmd != NULL;
  if (ok_build) {
    wchar_t *w0 = u8_to_wide(cmd, 1);
    ok_build = w0 && append_win_arg(&cmdline, w0) == 0;
    free(w0);
  }
  for (uint32_t i = 0; ok_build && i < nargs; i++) {
    wchar_t *wa = u8_to_wide(args[i + 1] ? args[i + 1] : "", 0);
    ok_build = wa && wbuf_putc(&cmdline, L' ') == 0 && append_win_arg(&cmdline, wa) == 0;
    free(wa);
  }
  wchar_t *envblock = NULL;
  if (ok_build && envc > 0) {
    wchar_t **pairs = (wchar_t **)malloc((size_t)envc * sizeof(wchar_t *));
    if (pairs) {
      for (uint32_t i = 0; i < envc; i++) pairs[i] = envp[i] ? u8_to_wide(envp[i], 0) : NULL;
      qsort(pairs, envc, sizeof(wchar_t *), cmp_wstr);
      size_t total = 1;
      for (uint32_t i = 0; i < envc; i++) if (pairs[i]) total += wcslen(pairs[i]) + 1;
      envblock = (wchar_t *)malloc(total * sizeof(wchar_t));
      if (envblock) {
        size_t off = 0;
        for (uint32_t i = 0; i < envc; i++) {
          if (!pairs[i]) continue;
          size_t l = wcslen(pairs[i]);
          wmemcpy(envblock + off, pairs[i], l);
          off += l + 1;
        }
        envblock[off] = 0;
      }
      for (uint32_t i = 0; i < envc; i++) free(pairs[i]);
      free(pairs);
    }
  }
  if (ok_build) {
    SECURITY_ATTRIBUTES sa;
    sa.nLength = sizeof(sa);
    sa.lpSecurityDescriptor = NULL;
    sa.bInheritHandle = TRUE;
    HANDLE nul = CreateFileW(L"NUL", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, NULL);
    STARTUPINFOW si;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    if (nul != INVALID_HANDLE_VALUE) {
      si.dwFlags |= STARTF_USESTDHANDLES;
      si.hStdInput = nul;
      si.hStdOutput = nul;
      si.hStdError = nul;
    }
    PROCESS_INFORMATION pi;
    ZeroMemory(&pi, sizeof(pi));
    DWORD flags = CREATE_UNICODE_ENVIRONMENT;
    if (CreateProcessW(wp_cmd, cmdline.data, NULL, NULL, TRUE, flags, envblock, NULL, &si, &pi)) {
      CloseHandle(pi.hThread);
      PendingChild *c = (PendingChild *)malloc(sizeof(PendingChild));
      if (c) {
        c->hProcess = pi.hProcess;
        c->pid = pi.dwProcessId;
        c->cb = cb;
        c->next = g_children;
        g_children = c;
        pid_result = (int)pi.dwProcessId;
      } else {
        CloseHandle(pi.hProcess);
        JS_FreeValue(ctx, cb);
      }
    } else {
      JS_FreeValue(ctx, cb);
    }
    if (nul != INVALID_HANDLE_VALUE) CloseHandle(nul);
  } else {
    JS_FreeValue(ctx, cb);
  }
  free(wp_cmd);
  free(cmdline.data);
  free(envblock);
#else
  char **argv_exec = (char **)calloc((size_t)nargs + 2, sizeof(char *));
  if (!argv_exec) {
    JS_FreeValue(ctx, cb);
    for (uint32_t i = 0; i <= nargs; i++) free(args[i]);
    free(args); free(envp); free(cmd);
    return JS_ThrowInternalError(ctx, "out of memory");
  }
  argv_exec[0] = cmd;
  for (uint32_t i = 0; i <= nargs; i++) argv_exec[i] = args[i];
  argv_exec[nargs + 1] = NULL;

  pid_t pid = fork();
  if (pid == 0) {
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, 0);
      dup2(devnull, 1);
      dup2(devnull, 2);
      if (devnull > 2) close(devnull);
    }
    if (envc > 0) execve(cmd, argv_exec, envp);
    else execv(cmd, argv_exec);
    _exit(127);
  }
  free(argv_exec);
  if (pid < 0) {
    JS_FreeValue(ctx, cb);
  } else {
    PendingChild *c = (PendingChild *)malloc(sizeof(PendingChild));
    if (c) {
      c->pid = pid;
      c->cb = cb;
      c->next = g_children;
      g_children = c;
      pid_result = (int)pid;
    } else {
      JS_FreeValue(ctx, cb);
      pid_result = (int)pid;
    }
  }
#endif

  for (uint32_t i = 0; i <= nargs; i++) free(args[i]);
  free(args);
  for (uint32_t i = 0; i < envc; i++) free(envp[i]);
  free(envp);
  free(cmd);
  return JS_NewInt32(ctx, pid_result);
}

static int poll_children(JSContext *ctx) {
  int exited = 0;
  PendingChild **pp = &g_children;
  while (*pp) {
    PendingChild *c = *pp;
    int done = 0;
    int code = 1;
#ifdef _WIN32
    if (WaitForSingleObject(c->hProcess, 0) == WAIT_OBJECT_0) {
      DWORD ec = 1;
      GetExitCodeProcess(c->hProcess, &ec);
      CloseHandle(c->hProcess);
      code = (int)ec;
      done = 1;
    }
#else
    int st = 0;
    pid_t r = waitpid(c->pid, &st, WNOHANG);
    if (r == c->pid) {
      done = 1;
      if (WIFEXITED(st)) code = WEXITSTATUS(st);
      else if (WIFSIGNALED(st)) code = 128 + WTERMSIG(st);
      else code = 1;
    } else if (r < 0 && errno != EINTR) {
      done = 1;
      code = 1;
    }
#endif
    if (done) {
      *pp = c->next;
      JSValue cb = c->cb;
      free(c);
      if (JS_IsFunction(ctx, cb)) {
        JSValue arg = JS_NewInt32(ctx, code);
        JSValue ret = JS_Call(ctx, cb, JS_UNDEFINED, 1, &arg);
        if (JS_IsException(ret)) print_exception(ctx);
        JS_FreeValue(ctx, ret);
        JS_FreeValue(ctx, arg);
      }
      JS_FreeValue(ctx, cb);
      exited = 1;
    } else {
      pp = &c->next;
    }
  }
  return exited;
}

static JSValue js_read_line(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val; (void)argc; (void)argv;
  fflush(stdout);
  size_t cap = 256, len = 0;
  char *buf = (char *)malloc(cap);
  if (!buf) return JS_ThrowInternalError(ctx, "out of memory");
  int ch;
  while ((ch = fgetc(stdin)) != EOF) {
    if (ch == '\n') break;
    if (len + 2 >= cap) {
      cap *= 2;
      char *nb = (char *)realloc(buf, cap);
      if (!nb) { free(buf); return JS_ThrowInternalError(ctx, "out of memory"); }
      buf = nb;
    }
    buf[len++] = (char)ch;
  }
  if (ch == EOF && len == 0) {
    free(buf);
    return JS_NULL;
  }
  JSValue s = JS_NewStringLen(ctx, buf, len);
  free(buf);
  return s;
}

static JSValue js_set_stdin_active(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  (void)this_val;
  int b = 0;
  if (argc >= 1) {
    b = JS_ToBool(ctx, argv[0]);
    if (b < 0) return JS_EXCEPTION;
  }
  g_stdin_active = b ? 1 : 0;
  return JS_UNDEFINED;
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

static void add_fn(JSContext *ctx, JSValue obj, const char *name, JSCFunction *fn, int nargs) {
  JS_SetPropertyStr(ctx, obj, name, JS_NewCFunction(ctx, fn, name, nargs));
}

static JSValue build_argv(JSContext *ctx, int argc, char **argv) {
  JSValue arr = JS_NewArray(ctx);
  uint32_t n = 0;
  JS_SetPropertyUint32(ctx, arr, n++, JS_NewString(ctx, argc > 0 ? argv[0] : "tideforge"));
  JS_SetPropertyUint32(ctx, arr, n++, JS_NewString(ctx, "/$tideforge/cli.cjs"));
  for (int i = 1; i < argc; i++) JS_SetPropertyUint32(ctx, arr, n++, JS_NewString(ctx, argv[i]));
  return arr;
}

static char *get_exec_path(const char *argv0) {
#ifdef _WIN32
  wchar_t wbuf[4096];
  DWORD n = GetModuleFileNameW(NULL, wbuf, 4096);
  if (n > 0 && n < 4096) {
    char *u8 = wide_to_u8(wbuf);
    if (u8) {
      slashes_inplace(u8);
      return u8;
    }
  }
#elif defined(__APPLE__)
  char buf[4096];
  uint32_t sz = (uint32_t)sizeof(buf);
  if (_NSGetExecutablePath(buf, &sz) == 0) {
    char resolved[PATH_MAX];
    if (realpath(buf, resolved)) return strdup(resolved);
    return strdup(buf);
  }
#else
  char buf[4096];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof(buf) - 1);
  if (n > 0) {
    buf[n] = 0;
    return strdup(buf);
  }
#endif
  return strdup(argv0 ? argv0 : "tideforge");
}

static void print_exception(JSContext *ctx) {
  JSValue ex = JS_GetException(ctx);
  const char *s = JS_ToCString(ctx, ex);
  fprintf(stderr, "err %s\n", s ? s : "(exception)");
  if (s) JS_FreeCString(ctx, s);
  JSValue stack = JS_GetPropertyStr(ctx, ex, "stack");
  if (!JS_IsUndefined(stack)) {
    const char *st = JS_ToCString(ctx, stack);
    if (st) {
      fprintf(stderr, "%s\n", st);
      JS_FreeCString(ctx, st);
    }
  }
  JS_FreeValue(ctx, stack);
  JS_FreeValue(ctx, ex);
}

int main(int argc, char **argv) {
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
  _setmode(_fileno(stderr), _O_BINARY);
#else
  signal(SIGPIPE, SIG_IGN);
#endif

  JSRuntime *rt = JS_NewRuntime();
  if (!rt) {
    fprintf(stderr, "err failed to create QuickJS runtime\n");
    return 1;
  }
  JS_SetMemoryLimit(rt, (size_t)1024 * 1024 * 1024);
  JS_SetMaxStackSize(rt, (size_t)8 * 1024 * 1024);
  JSContext *ctx = JS_NewContext(rt);
  if (!ctx) {
    fprintf(stderr, "err failed to create QuickJS context\n");
    JS_FreeRuntime(rt);
    return 1;
  }
  g_ctx = ctx;

  JSValue global = JS_GetGlobalObject(ctx);
  JSValue native = JS_NewObject(ctx);
  add_fn(ctx, native, "readFile", js_read_file, 1);
  add_fn(ctx, native, "writeFile", js_write_file, 2);
  add_fn(ctx, native, "exists", js_exists, 1);
  add_fn(ctx, native, "mkdir", js_mkdir, 1);
  add_fn(ctx, native, "rmrf", js_rmrf, 1);
  add_fn(ctx, native, "readdir", js_readdir, 1);
  add_fn(ctx, native, "stat", js_stat, 1);
  add_fn(ctx, native, "mkdtemp", js_mkdtemp, 1);
  add_fn(ctx, native, "cwd", js_cwd, 0);
  add_fn(ctx, native, "getenv", js_getenv, 1);
  add_fn(ctx, native, "setenv", js_setenv, 2);
  add_fn(ctx, native, "unsetenv", js_unsetenv, 1);
  add_fn(ctx, native, "environ", js_environ, 0);
  add_fn(ctx, native, "writeOut", js_write_out, 1);
  add_fn(ctx, native, "writeErr", js_write_err, 1);
  add_fn(ctx, native, "now", js_now, 0);
  add_fn(ctx, native, "availableParallelism", js_available_parallelism, 0);
  add_fn(ctx, native, "sha256", js_sha256, 1);
  add_fn(ctx, native, "deflate", js_deflate, 2);
  add_fn(ctx, native, "inflate", js_inflate, 1);
  add_fn(ctx, native, "utf8Encode", js_utf8_encode, 1);
  add_fn(ctx, native, "utf8Decode", js_utf8_decode, 1);
  add_fn(ctx, native, "utf8ByteLength", js_utf8_byte_length, 1);
  add_fn(ctx, native, "spawn", js_spawn, 4);
  add_fn(ctx, native, "readLine", js_read_line, 0);
  add_fn(ctx, native, "setStdinActive", js_set_stdin_active, 1);
  JS_SetPropertyStr(ctx, native, "argv", build_argv(ctx, argc, argv));
  char *exec_path = get_exec_path(argc > 0 ? argv[0] : "tideforge");
  JS_SetPropertyStr(ctx, native, "execPath", JS_NewString(ctx, exec_path ? exec_path : "tideforge"));
  JS_SetPropertyStr(ctx, native, "platform", JS_NewString(ctx, TF_PLATFORM));
  JS_SetPropertyStr(ctx, native, "arch", JS_NewString(ctx, TF_ARCH));
  JS_SetPropertyStr(ctx, global, "__native", native);

  JSValue r = JS_Eval(ctx, (const char *)tideforge_app_js, (size_t)tideforge_app_js_len, "app.js", JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(r)) {
    print_exception(ctx);
    free(exec_path);
    JS_FreeValue(ctx, global);
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
    return 1;
  }
  JS_FreeValue(ctx, r);

  int failed = 0;
  for (;;) {
    int ran_jobs = 0;
    for (;;) {
      JSContext *ctx1 = NULL;
      int err = JS_ExecutePendingJob(rt, &ctx1);
      if (err == 0) break;
      if (err < 0) {
        print_exception(ctx1 ? ctx1 : ctx);
        failed = 1;
        break;
      }
      ran_jobs = 1;
    }
    if (failed) break;

    if (g_children) {
      int exited = poll_children(ctx);
      if (!exited && !ran_jobs) sleep_ms(1);
      continue;
    }

    if (g_stdin_active) {
      JSValue fn = JS_GetPropertyStr(ctx, global, "__tideforgePumpStdin");
      if (!JS_IsFunction(ctx, fn)) {
        JS_FreeValue(ctx, fn);
        g_stdin_active = 0;
        continue;
      }
      JSValue pumpRes = JS_Call(ctx, fn, JS_UNDEFINED, 0, NULL);
      JS_FreeValue(ctx, fn);
      if (JS_IsException(pumpRes)) {
        print_exception(ctx);
        failed = 1;
        break;
      }
      JS_FreeValue(ctx, pumpRes);
      continue;
    }
    break;
  }

  int code = failed ? 1 : 0;
  if (!failed) {
    JSValue proc = JS_GetPropertyStr(ctx, global, "process");
    if (!JS_IsException(proc) && !JS_IsUndefined(proc)) {
      JSValue ec = JS_GetPropertyStr(ctx, proc, "exitCode");
      if (!JS_IsUndefined(ec)) JS_ToInt32(ctx, &code, ec);
      JS_FreeValue(ctx, ec);
    }
    JS_FreeValue(ctx, proc);
  }

  free(exec_path);
  JS_FreeValue(ctx, global);
  fflush(stdout);
  fflush(stderr);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);
  return code;
}
