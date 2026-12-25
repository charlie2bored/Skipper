/* Skipper.exe: a small window that runs the bot in the background.
 * Build: python -m ziglang cc -target x86_64-windows-gnu -O2 -s -municode -Wl,--subsystem,windows (all one line)
 *          skipper.c skipper.rc -o ../Skipper.exe -lcomctl32 -lgdi32 -ldwmapi -lshell32 -luser32
 * It starts "runtime\node.exe src\index.js" and shows what the bot reports.
 * Lines from the bot that start with "@" are messages for this window; the rest go under Details.
 */
#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define WM_LINE (WM_APP + 1) /* wParam: run number, lParam: malloc'd wide string */
#define WM_ENDED (WM_APP + 2) /* wParam: run number */
enum { ID_SAVE = IDOK, ID_PASTE = 100, ID_GET, ID_INVITE, ID_POWER, ID_TOKEN, ID_DETAILS, ID_EDIT, ID_LOG };
enum State { STARTING, NEED_TOKEN, SAVING, ONLINE, STOPPED };

#define BG RGB(30, 31, 34)
#define FIELD RGB(17, 18, 20)
#define TEXT_MAIN RGB(242, 243, 245)
#define TEXT_SOFT RGB(181, 186, 193)
#define TEAL RGB(45, 212, 191)
#define TEAL_DOWN RGB(20, 160, 144)
#define GREY RGB(64, 66, 73)
#define GREY_DOWN RGB(84, 87, 95)
#define AMBER RGB(250, 180, 60)
#define RED RGB(242, 100, 100)
#define WIDTH 540
#define HEIGHT 372
#define LOG_HEIGHT 210

static HWND win, edit, logBox;
static HFONT fontTitle, fontText, fontBold, fontMono;
static HBRUSH bgBrush, fieldBrush;
static HICON bigIcon;
static UINT dpi = 96;
static enum State state = STARTING;
static WCHAR folder[MAX_PATH], invite[1024], notice[600], headline[200];
static BOOL details;

static HANDLE process, job, toChild;
static WPARAM run;

static int S(int v) { return MulDiv(v, (int)dpi, 96); }

/* ---- running the bot ---- */

typedef struct { HANDLE pipe, process; WPARAM run; } Reader;

static DWORD WINAPI readOutput(void *arg) {
  Reader *r = arg;
  char line[8192];
  size_t used = 0;
  char chunk[2048];
  DWORD got;
  while (ReadFile(r->pipe, chunk, sizeof chunk, &got, NULL) && got) {
    for (DWORD i = 0; i < got; i++) {
      if (chunk[i] != '\n' && used < sizeof line - 1) { if (chunk[i] != '\r') line[used++] = chunk[i]; continue; }
      line[used] = 0;
      int n = MultiByteToWideChar(CP_UTF8, 0, line, -1, NULL, 0);
      WCHAR *wide = malloc((size_t)(n + 1) * sizeof(WCHAR));
      if (wide) {
        MultiByteToWideChar(CP_UTF8, 0, line, -1, wide, n);
        if (!PostMessageW(win, WM_LINE, r->run, (LPARAM)wide)) free(wide);
      }
      used = 0;
    }
  }
  WaitForSingleObject(r->process, 5000);
  CloseHandle(r->process);
  CloseHandle(r->pipe);
  PostMessageW(win, WM_ENDED, r->run, 0);
  free(r);
  return 0;
}

/* Starts node with a script, hidden, with its input and output connected to this window. */
static BOOL startNode(const WCHAR *script) {
  SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE };
  HANDLE outRead, outWrite, inRead, inWrite;
  if (!CreatePipe(&outRead, &outWrite, &sa, 0)) return FALSE;
  if (!CreatePipe(&inRead, &inWrite, &sa, 0)) { CloseHandle(outRead); CloseHandle(outWrite); return FALSE; }
  SetHandleInformation(outRead, HANDLE_FLAG_INHERIT, 0);
  SetHandleInformation(inWrite, HANDLE_FLAG_INHERIT, 0);

  WCHAR exe[MAX_PATH + 32], command[MAX_PATH + 128];
  swprintf(exe, MAX_PATH + 32, L"%ls\\runtime\\node.exe", folder);
  swprintf(command, MAX_PATH + 128, L"\"%ls\" %ls", exe, script);
  STARTUPINFOW si = { .cb = sizeof si, .dwFlags = STARTF_USESTDHANDLES, .hStdInput = inRead, .hStdOutput = outWrite, .hStdError = outWrite };
  PROCESS_INFORMATION pi;
  BOOL ok = CreateProcessW(exe, command, NULL, NULL, TRUE, CREATE_NO_WINDOW | CREATE_SUSPENDED, NULL, folder, &si, &pi);
  CloseHandle(outWrite);
  CloseHandle(inRead);
  if (!ok) { CloseHandle(outRead); CloseHandle(inWrite); return FALSE; }

  /* Everything the bot starts belongs to this job, so nothing is left running if this window goes away. */
  job = CreateJobObjectW(NULL, NULL);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = { 0 };
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits);
  AssignProcessToJobObject(job, pi.hProcess);
  ResumeThread(pi.hThread);
  CloseHandle(pi.hThread);

  Reader *r = malloc(sizeof *r);
  process = pi.hProcess;
  toChild = inWrite;
  DuplicateHandle(GetCurrentProcess(), process, GetCurrentProcess(), &r->process, 0, FALSE, DUPLICATE_SAME_ACCESS);
  r->pipe = outRead;
  r->run = ++run;
  HANDLE thread = CreateThread(NULL, 0, readOutput, r, 0, NULL);
  if (thread) CloseHandle(thread);
  return TRUE;
}

/* Closing the bot's input asks it to leave voice channels and quit. After 3 seconds it's stopped anyway. */
static void stopNode(void) {
  if (!process) return;
  run++; /* ignore anything it still has to say */
  if (toChild) CloseHandle(toChild);
  WaitForSingleObject(process, 3000);
  CloseHandle(process);
  CloseHandle(job);
  process = job = toChild = NULL;
}

/* ---- the window ---- */

static void addLog(const WCHAR *line) {
  int length = GetWindowTextLengthW(logBox);
  if (length > 60000) { SendMessageW(logBox, EM_SETSEL, 0, 30000); SendMessageW(logBox, EM_REPLACESEL, FALSE, (LPARAM)L""); length = GetWindowTextLengthW(logBox); }
  SendMessageW(logBox, EM_SETSEL, (WPARAM)length, length);
  SendMessageW(logBox, EM_REPLACESEL, FALSE, (LPARAM)line);
  SendMessageW(logBox, EM_REPLACESEL, FALSE, (LPARAM)L"\r\n");
}

static void place(HWND h, int x, int y, int w, int ht, BOOL show) {
  SetWindowPos(h, NULL, S(x), S(y), S(w), S(ht), SWP_NOZORDER | SWP_NOACTIVATE | (show ? SWP_SHOWWINDOW : SWP_HIDEWINDOW));
}
static HWND button(int id) { return GetDlgItem(win, id); }

static void layout(void) {
  BOOL token = state == NEED_TOKEN || state == SAVING;
  place(edit, 34, 212, 372, 24, token);
  place(button(ID_PASTE), 424, 204, 86, 40, token);
  place(button(ID_SAVE), 24, 260, 236, 42, token);
  place(button(ID_GET), 272, 260, 238, 42, token);
  place(button(ID_INVITE), 24, 260, 236, 42, state == ONLINE);
  place(button(ID_POWER), state == ONLINE ? 272 : 24, 260, 238, 42, state == ONLINE || state == STOPPED);
  place(button(ID_TOKEN), state == STOPPED ? 272 : 24, state == STOPPED ? 260 : 322, state == STOPPED ? 238 : 130, state == STOPPED ? 42 : 34, state == ONLINE || state == STOPPED);
  place(button(ID_DETAILS), 380, 322, 130, 34, TRUE);
  place(logBox, 24, HEIGHT, WIDTH - 48, LOG_HEIGHT - 24, details);
  SetWindowTextW(button(ID_POWER), state == ONLINE ? L"Turn off" : L"Turn on");
  SetWindowTextW(button(ID_DETAILS), details ? L"Hide details" : L"Show details");
  EnableWindow(edit, state == NEED_TOKEN);
  EnableWindow(button(ID_SAVE), state == NEED_TOKEN);
  EnableWindow(button(ID_PASTE), state == NEED_TOKEN);
  InvalidateRect(win, NULL, TRUE);
}

static void resize(void) {
  RECT r = { 0, 0, S(WIDTH), S(HEIGHT + (details ? LOG_HEIGHT : 0)) };
  AdjustWindowRectExForDpi(&r, (DWORD)GetWindowLongPtrW(win, GWL_STYLE), FALSE, 0, dpi);
  SetWindowPos(win, NULL, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
}

static void setState(enum State next, const WCHAR *title, const WCHAR *text) {
  state = next;
  wcsncpy(headline, title, 199);
  wcsncpy(notice, text, 599);
  /* Keep the computer awake while the bot is on. The screen may still turn off. */
  SetThreadExecutionState(next == ONLINE ? ES_CONTINUOUS | ES_SYSTEM_REQUIRED : ES_CONTINUOUS);
  layout();
  if (next == NEED_TOKEN) SetFocus(edit);
}

static void startBot(void) {
  stopNode();
  setState(STARTING, L"Starting…", L"This takes a few seconds.");
  if (!startNode(L"src\\index.js")) {
    setState(STOPPED, L"Skipper couldn't start", L"Keep Skipper.exe inside the SkipperBot folder, next to the \"runtime\" folder. Then try again.");
  }
}

static void askForToken(const WCHAR *problem) {
  stopNode();
  setState(NEED_TOKEN, L"Connect Skipper to Discord", problem ? problem
    : L"Paste your bot token. To find it, click \"Get my token\", open your Skipper app, go to the Bot page and click Reset Token.");
}

static void saveToken(void) {
  WCHAR token[256];
  char bytes[1024];
  int length = GetWindowTextW(edit, token, 256);
  if (!length) return askForToken(L"The box is empty. Copy your token from Discord, then click Paste.");
  int n = WideCharToMultiByte(CP_UTF8, 0, token, length, bytes, sizeof bytes, NULL, NULL);
  stopNode();
  setState(SAVING, L"Checking your token…", L"Asking Discord if it works.");
  if (startNode(L"scripts\\save-token.js")) {
    DWORD written;
    WriteFile(toChild, bytes, (DWORD)n, &written, NULL);
    CloseHandle(toChild);
    toChild = NULL;
  } else setState(STOPPED, L"Skipper couldn't start", L"Keep Skipper.exe inside the SkipperBot folder, next to the \"runtime\" folder. Then try again.");
  SecureZeroMemory(token, sizeof token);
  SecureZeroMemory(bytes, sizeof bytes);
}

static const WCHAR *after(const WCHAR *line, const WCHAR *start) {
  size_t n = wcslen(start);
  return wcsncmp(line, start, n) ? NULL : line + n;
}

static void onLine(const WCHAR *line) {
  const WCHAR *rest;
  if ((rest = after(line, L"@online "))) {
    int servers = _wtoi(rest);
    WCHAR text[300];
    if (servers == 0) wcscpy(text, L"One step left: click \"Add to a server\", pick your server in the browser, and click Authorize.");
    else swprintf(text, 300, L"In %d server%ls. Join a voice channel in Discord and type /play. You can minimize this window, but closing it turns Skipper off.", servers, servers == 1 ? L"" : L"s");
    setState(ONLINE, L"Skipper is online", text);
  } else if ((rest = after(line, L"@invite "))) {
    wcsncpy(invite, rest, 1023);
  } else if (!wcscmp(line, L"@needtoken")) {
    askForToken(NULL);
  } else if ((rest = after(line, L"@badtoken "))) {
    askForToken(rest);
  } else if (!wcscmp(line, L"@saved")) {
    SetWindowTextW(edit, L"");
    startBot();
  } else if (*line && *line != L'@') addLog(line);
}

static void openLink(const WCHAR *url) {
  if (after(url, L"https://discord.com/")) ShellExecuteW(win, L"open", url, NULL, NULL, SW_SHOWNORMAL);
}

static void drawButton(const DRAWITEMSTRUCT *d) {
  BOOL main = d->CtlID == ID_SAVE || d->CtlID == ID_INVITE || (d->CtlID == ID_POWER && state == STOPPED);
  BOOL down = d->itemState & ODS_SELECTED, off = d->itemState & ODS_DISABLED;
  FillRect(d->hDC, &d->rcItem, bgBrush);
  COLORREF fill = off ? GREY : main ? (down ? TEAL_DOWN : TEAL) : (down ? GREY_DOWN : GREY);
  HBRUSH b = CreateSolidBrush(fill);
  BOOL focused = (d->itemState & ODS_FOCUS) && !(d->itemState & ODS_NOFOCUSRECT);
  HPEN p = CreatePen(PS_SOLID, S(2), focused ? TEXT_MAIN : fill);
  HGDIOBJ oldB = SelectObject(d->hDC, b), oldP = SelectObject(d->hDC, p), oldF = SelectObject(d->hDC, fontBold);
  RoundRect(d->hDC, d->rcItem.left + 1, d->rcItem.top + 1, d->rcItem.right - 1, d->rcItem.bottom - 1, S(12), S(12));
  WCHAR text[64];
  GetWindowTextW(d->hwndItem, text, 64);
  SetBkMode(d->hDC, TRANSPARENT);
  SetTextColor(d->hDC, off ? TEXT_SOFT : main ? RGB(10, 40, 38) : TEXT_MAIN);
  RECT r = d->rcItem;
  DrawTextW(d->hDC, text, -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
  SelectObject(d->hDC, oldB); SelectObject(d->hDC, oldP); SelectObject(d->hDC, oldF);
  DeleteObject(b); DeleteObject(p);
}

static void paint(HDC dc) {
  RECT all;
  GetClientRect(win, &all);
  FillRect(dc, &all, bgBrush);
  SetBkMode(dc, TRANSPARENT);
  DrawIconEx(dc, S(24), S(24), bigIcon, S(80), S(80), 0, NULL, DI_NORMAL);

  SetTextColor(dc, TEXT_MAIN);
  SelectObject(dc, fontTitle);
  RECT r = { S(124), S(28), S(WIDTH - 24), S(66) };
  DrawTextW(dc, L"Skipper", -1, &r, DT_LEFT | DT_SINGLELINE | DT_VCENTER);

  COLORREF color = state == ONLINE ? TEAL : state == STOPPED ? RED : AMBER;
  HBRUSH dot = CreateSolidBrush(color);
  HPEN pen = CreatePen(PS_SOLID, 1, color);
  HGDIOBJ oldB = SelectObject(dc, dot), oldP = SelectObject(dc, pen);
  Ellipse(dc, S(126), S(79), S(138), S(91));
  SelectObject(dc, oldB); SelectObject(dc, oldP);
  DeleteObject(dot); DeleteObject(pen);
  SelectObject(dc, fontBold);
  r = (RECT){ S(146), S(70), S(WIDTH - 24), S(100) };
  DrawTextW(dc, headline, -1, &r, DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS);

  BOOL token = state == NEED_TOKEN || state == SAVING;
  SelectObject(dc, fontText);
  SetTextColor(dc, TEXT_SOFT);
  r = (RECT){ S(24), S(124), S(WIDTH - 24), S(token ? 198 : 250) };
  DrawTextW(dc, notice, -1, &r, DT_LEFT | DT_WORDBREAK);
  if (token) {
    HPEN border = CreatePen(PS_SOLID, 1, GREY_DOWN);
    oldB = SelectObject(dc, fieldBrush); oldP = SelectObject(dc, border);
    RoundRect(dc, S(24), S(204), S(414), S(244), S(12), S(12));
    SelectObject(dc, oldB); SelectObject(dc, oldP);
    DeleteObject(border);
  }
}

static void makeFonts(void) {
  HFONT *fonts[] = { &fontTitle, &fontText, &fontBold, &fontMono };
  int sizes[] = { 26, 16, 16, 13 }, weights[] = { FW_BOLD, FW_NORMAL, FW_SEMIBOLD, FW_NORMAL };
  for (int i = 0; i < 4; i++) {
    if (*fonts[i]) DeleteObject(*fonts[i]);
    *fonts[i] = CreateFontW(-S(sizes[i]), 0, 0, 0, weights[i], 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, i == 3 ? L"Consolas" : L"Segoe UI");
  }
  SendMessageW(edit, WM_SETFONT, (WPARAM)fontText, TRUE);
  SendMessageW(logBox, WM_SETFONT, (WPARAM)fontMono, TRUE);
}

static LRESULT CALLBACK proc(HWND h, UINT msg, WPARAM w, LPARAM l) {
  switch (msg) {
    case WM_CREATE: {
      win = h;
      dpi = GetDpiForWindow(h);
      HINSTANCE inst = GetModuleHandleW(NULL);
      edit = CreateWindowExW(0, L"EDIT", L"", WS_CHILD | WS_TABSTOP | ES_AUTOHSCROLL | ES_PASSWORD, 0, 0, 0, 0, h, (HMENU)ID_EDIT, inst, NULL);
      SendMessageW(edit, EM_SETLIMITTEXT, 200, 0);
      SendMessageW(edit, EM_SETCUEBANNER, TRUE, (LPARAM)L"Bot token");
      struct { int id; const WCHAR *text; } list[] = {
        { ID_PASTE, L"Paste" }, { ID_SAVE, L"Save and start" }, { ID_GET, L"Get my token" }, { ID_INVITE, L"Add to a server" },
        { ID_POWER, L"Turn off" }, { ID_TOKEN, L"Change token" }, { ID_DETAILS, L"Show details" },
      };
      for (int i = 0; i < 7; i++) CreateWindowExW(0, L"BUTTON", list[i].text, WS_CHILD | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0, h, (HMENU)(INT_PTR)list[i].id, inst, NULL);
      logBox = CreateWindowExW(0, L"EDIT", L"", WS_CHILD | WS_VSCROLL | WS_TABSTOP | ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL, 0, 0, 0, 0, h, (HMENU)ID_LOG, inst, NULL);
      SendMessageW(logBox, EM_SETLIMITTEXT, 100000, 0);
      makeFonts();
      return 0;
    }
    case WM_LINE:
      if (w == run) onLine((WCHAR *)l);
      free((void *)l);
      return 0;
    case WM_ENDED:
      if (w != run) return 0;
      stopNode();
      if (state == STARTING || state == ONLINE || state == SAVING) {
        details = TRUE;
        resize();
        setState(STOPPED, L"Skipper stopped", L"Check your internet connection and click Turn on. If it keeps happening, send the details below to Claude.");
      }
      return 0;
    case WM_COMMAND:
      switch (LOWORD(w)) {
        case ID_PASTE: SetWindowTextW(edit, L""); SendMessageW(edit, WM_PASTE, 0, 0); SetFocus(edit); break;
        case ID_SAVE: if (state == NEED_TOKEN) saveToken(); break;
        case ID_GET: openLink(L"https://discord.com/developers/applications"); break;
        case ID_INVITE: openLink(invite); break;
        case ID_TOKEN: askForToken(NULL); break;
        case ID_POWER:
          if (state == ONLINE) { stopNode(); setState(STOPPED, L"Skipper is off", L"Click Turn on when you want music again."); }
          else startBot();
          break;
        case ID_DETAILS: details = !details; resize(); layout(); break;
      }
      return 0;
    case WM_DRAWITEM: drawButton((DRAWITEMSTRUCT *)l); return TRUE;
    case WM_CTLCOLOREDIT: case WM_CTLCOLORSTATIC:
      SetTextColor((HDC)w, TEXT_MAIN); SetBkColor((HDC)w, FIELD);
      return (LRESULT)fieldBrush;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: {
      PAINTSTRUCT ps;
      HDC dc = BeginPaint(h, &ps);
      RECT r;
      GetClientRect(h, &r);
      HDC mem = CreateCompatibleDC(dc); /* drawn off-screen first so it doesn't flicker */
      HBITMAP bmp = CreateCompatibleBitmap(dc, r.right, r.bottom);
      HGDIOBJ old = SelectObject(mem, bmp);
      paint(mem);
      BitBlt(dc, 0, 0, r.right, r.bottom, mem, 0, 0, SRCCOPY);
      SelectObject(mem, old); DeleteObject(bmp); DeleteDC(mem);
      EndPaint(h, &ps);
      return 0;
    }
    case WM_DPICHANGED: {
      dpi = HIWORD(w);
      RECT *r = (RECT *)l;
      SetWindowPos(h, NULL, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
      makeFonts();
      layout();
      return 0;
    }
    case WM_CLOSE:
      if (state == ONLINE && MessageBoxW(h, L"Closing this window turns Skipper off and stops the music.\n\nTo keep it running, minimize the window instead.", L"Turn Skipper off?", MB_OKCANCEL | MB_ICONQUESTION) != IDOK) return 0;
      DestroyWindow(h);
      return 0;
    case WM_ENDSESSION: if (w) stopNode(); return 0;
    case WM_DESTROY: ShowWindow(h, SW_HIDE); stopNode(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(h, msg, w, l);
}

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE prev, PWSTR args, int show) {
  (void)prev; (void)args;
  CreateMutexW(NULL, FALSE, L"Local\\SkipperBotWindow");
  if (GetLastError() == ERROR_ALREADY_EXISTS) { /* already open, so bring that one forward */
    HWND other = FindWindowW(L"SkipperBotWindow", NULL);
    if (other) { ShowWindow(other, SW_RESTORE); SetForegroundWindow(other); }
    return 0;
  }
  GetModuleFileNameW(NULL, folder, MAX_PATH);
  WCHAR *slash = wcsrchr(folder, L'\\');
  if (slash) *slash = 0;
  SetEnvironmentVariableW(L"SKIPPER_APP", L"1");

  InitCommonControls();
  bgBrush = CreateSolidBrush(BG);
  fieldBrush = CreateSolidBrush(FIELD);
  bigIcon = LoadImageW(inst, MAKEINTRESOURCEW(1), IMAGE_ICON, 256, 256, 0);
  WNDCLASSEXW c = { .cbSize = sizeof c, .lpfnWndProc = proc, .hInstance = inst, .hCursor = LoadCursorW(NULL, (LPCWSTR)IDC_ARROW),
    .hIcon = LoadIconW(inst, MAKEINTRESOURCEW(1)), .lpszClassName = L"SkipperBotWindow" };
  RegisterClassExW(&c);
  CreateWindowExW(0, L"SkipperBotWindow", L"Skipper", (WS_OVERLAPPEDWINDOW & ~(WS_THICKFRAME | WS_MAXIMIZEBOX)) | WS_CLIPCHILDREN,
    CW_USEDEFAULT, CW_USEDEFAULT, 560, 420, NULL, NULL, inst, NULL);
  if (!win) return 1;
  BOOL dark = TRUE;
  DwmSetWindowAttribute(win, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &dark, sizeof dark);
  resize();
  startBot();
  ShowWindow(win, show);

  MSG m;
  while (GetMessageW(&m, NULL, 0, 0) > 0) {
    if (!IsDialogMessageW(win, &m)) { TranslateMessage(&m); DispatchMessageW(&m); }
  }
  return 0;
}
