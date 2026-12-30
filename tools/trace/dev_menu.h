#pragma once
// A small window next to the game, for recording Board Game Island: choose what the dice land on, walk anywhere, and
// what the full trace records. Every button has a key too. Shown when WP_DEV_MENU is set (bgi-trace-run.bat sets it).
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <cstdio>
#include <string>
#include <thread>
#include "wp/dev.h"
#include "wp/full_trace.h"

namespace wp::dev::menu {

struct Button { RECT at; const char* text; const char* key; int id; };
enum { Die0 = 0, Walk = 10, Record = 11, Minigames = 12 };
constexpr int kWidth = 372, kHeight = 420;
constexpr Button kButtons[] = {
    {{12, 44, 116, 74}, "Random", "", Die0},
    {{122, 44, 158, 74}, "1", "F1", 1}, {{163, 44, 199, 74}, "2", "F2", 2}, {{204, 44, 240, 74}, "3", "F3", 3},
    {{245, 44, 281, 74}, "4", "F4", 4}, {{286, 44, 322, 74}, "5", "F5", 5}, {{327, 44, 363, 74}, "6", "F6", 6},
    {{12, 152, 360, 184}, "Walk anywhere", "F7", Walk},
    {{12, 318, 360, 350}, "Record", "F8", Record},
    {{12, 356, 360, 388}, "Record minigames too", "", Minigames},
};
inline HWND g_window = nullptr;

inline bool wanted() { const char* v = std::getenv("WP_DEV_MENU"); return v && *v && *v != '0'; }

inline bool lit(int id) {
    if (id <= 6) return g_die == id;
    if (id == Walk) return g_walk;
    if (id == Record) return !g_pause;
    return g_minigames;
}

inline void press(int id) {
    if (id <= 6) g_die = (g_die == id ? 0 : id);
    else if (id == Walk) g_walk = !g_walk;
    else if (id == Record) g_pause = !g_pause;
    else g_minigames = !g_minigames;
    if (id <= 6) ft::event("dev die %d", g_die.load()); else ft::event("dev walk %d", g_walk ? 1 : 0);
    if (g_window) InvalidateRect(g_window, nullptr, FALSE);
}

/** F1 to F8 in the game's window. */
inline bool key(unsigned code) {
    if (!g_window || code < VK_F1 || code > VK_F8) return false;
    press(code <= VK_F6 ? static_cast<int>(code - VK_F1 + 1) : code == VK_F7 ? Walk : Record);
    return true;
}

/** A click here is not a click in the game. */
inline bool under_cursor() {
    POINT p; RECT r;
    return g_window && GetCursorPos(&p) && GetWindowRect(g_window, &r) && PtInRect(&r, p);
}

inline void paint(HWND window) {
    PAINTSTRUCT ps;
    HDC screen = BeginPaint(window, &ps);
    RECT all; GetClientRect(window, &all);
    HDC dc = CreateCompatibleDC(screen);
    HBITMAP bitmap = CreateCompatibleBitmap(screen, all.right, all.bottom);
    HGDIOBJ old = SelectObject(dc, bitmap);
    static HFONT plain = CreateFontA(-14, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, "Segoe UI");
    static HFONT bold = CreateFontA(-14, 0, 0, 0, FW_BOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, "Segoe UI");
    static HBRUSH back = CreateSolidBrush(RGB(30, 34, 42)), off = CreateSolidBrush(RGB(58, 64, 78)), light = CreateSolidBrush(RGB(38, 132, 92));
    FillRect(dc, &all, back);
    SetBkMode(dc, TRANSPARENT);
    auto text = [&](int x, int y, int w, int h, const char* s, bool strong, COLORREF c, UINT how = DT_LEFT | DT_WORDBREAK) {
        RECT r{x, y, x + w, y + h};
        SelectObject(dc, strong ? bold : plain); SetTextColor(dc, c); DrawTextA(dc, s, -1, &r, how);
    };
    const COLORREF white = RGB(240, 242, 246), grey = RGB(170, 178, 192);
    text(12, 14, 348, 24, "Every die lands on", true, white);
    text(12, 80, 348, 40, "The die really lands on it. High numbers win a challenge, low ones lose it.", false, grey);
    text(12, 126, 348, 24, "The game's own debug mode", true, white);
    text(12, 190, 348, 90, "After a roll: hold Up or Down to walk, and press B to land there.\nIn a challenge roll: hold A to win, hold B to lose.\nTurn it off again for a normal move.", false, grey);
    text(12, 292, 348, 24, "Recording", true, white);
    for (const Button& b : kButtons) {
        FillRect(dc, &b.at, lit(b.id) ? light : off);
        std::string s = b.text;
        if (b.id == Walk || b.id == Minigames) s += lit(b.id) ? ": on" : ": off";
        if (b.id == Record) s = !ft::state().enabled ? "Not recording (no trace folder)" : g_pause ? "Paused" : !ft::on() ? "Stopped: the disk is full" : g_minigame && !g_minigames ? "Waiting for the minigame to end" : "Recording";
        if (*b.key && b.id > 6) s += std::string("  (") + b.key + ")";
        RECT r = b.at;
        SelectObject(dc, bold); SetTextColor(dc, white);
        DrawTextA(dc, s.c_str(), -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    char line[96];
    std::snprintf(line, sizeof line, "%.2f GB saved. F1 to F6 work in the game too.", static_cast<double>(ft::state().total_bytes.load()) / 1e9);
    text(12, 394, 348, 22, line, false, grey);
    BitBlt(screen, 0, 0, all.right, all.bottom, dc, 0, 0, SRCCOPY);
    SelectObject(dc, old); DeleteObject(bitmap); DeleteDC(dc);
    EndPaint(window, &ps);
}

inline LRESULT CALLBACK proc(HWND window, UINT message, WPARAM w, LPARAM l) {
    switch (message) {
    case WM_MOUSEACTIVATE: return MA_NOACTIVATE; // (the game keeps the keyboard)
    case WM_LBUTTONDOWN:
    case WM_LBUTTONDBLCLK: {
        POINT p{static_cast<short>(LOWORD(l)), static_cast<short>(HIWORD(l))};
        for (const Button& b : kButtons) if (PtInRect(&b.at, p)) press(b.id);
        return 0;
    }
    case WM_TIMER: InvalidateRect(window, nullptr, FALSE); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: paint(window); return 0;
    case WM_CLOSE: ShowWindow(window, SW_MINIMIZE); return 0;
    }
    return DefWindowProcA(window, message, w, l);
}

inline void open() {
    if (!wanted()) return;
    std::thread([] {
        WNDCLASSA c{};
        c.lpfnWndProc = proc; c.hInstance = GetModuleHandleA(nullptr); c.lpszClassName = "WiiPartyDevMenu"; c.hCursor = LoadCursor(nullptr, IDC_ARROW);
        RegisterClassA(&c);
        RECT work, r{0, 0, kWidth, kHeight};
        SystemParametersInfoA(SPI_GETWORKAREA, 0, &work, 0);
        const DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX, ex = WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_APPWINDOW;
        AdjustWindowRectEx(&r, style, FALSE, ex);
        const int width = r.right - r.left, height = r.bottom - r.top;
        g_window = CreateWindowExA(ex, "WiiPartyDevMenu", "Wii Party dev menu", style, work.right - width - 8, work.bottom - height - 8, width, height, nullptr, nullptr, c.hInstance, nullptr);
        if (!g_window) return;
        ShowWindow(g_window, SW_SHOWNOACTIVATE);
        SetTimer(g_window, 1, 300, nullptr);
        MSG m;
        while (GetMessageA(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageA(&m); }
    }).detach();
}

}
