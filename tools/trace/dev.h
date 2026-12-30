#pragma once
// The dev menu's switches (for Party Island's recordings). See dev_menu.h.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include "wp/memory.h"

namespace wp::dev {

inline std::atomic<int> g_die{0};        // every die lands on this (0: the game decides)
inline std::atomic<bool> g_walk{false};  // the game's own debug switch
inline std::atomic<bool> g_board{false};     // Board Game Island is loaded
inline std::atomic<bool> g_minigame{false};  // a minigame started from it, until the board is back
inline std::atomic<bool> g_minigames{false}; // record minigames too
inline std::atomic<bool> g_pause{false};     // record nothing for now

/** Every file the game reads: a minigame's code (rel/mgNNN.rel) or a board's (rel/mr001.rel). */
inline void file(const char* path) {
    const char* rel = std::strstr(path, "/rel/m");
    if (!rel) return;
    if (rel[6] == 'r') { g_minigame = false; if (std::strstr(rel, "mr001")) g_board = true; }
    else if (rel[6] == 'g' && g_board) { g_board = false; g_minigame = true; }
}

inline bool record_now() { return !g_pause && (!g_minigame || g_minigames); }

/** Called where the game has just picked at random which side a die lands on: side (0 to 5), and the die's six numbers. */
inline uint32_t side(uint32_t picked, uint32_t numbers) {
    const int want = g_die.load(std::memory_order_relaxed);
    if (want == 0) return picked;
    int best = 1000;
    uint32_t found = picked;
    for (uint32_t i = 0; i < 6; i++) { // (a die without that number: the nearest it has)
        const int away = std::abs(static_cast<int8_t>(rd8(numbers + i)) - want);
        if (away < best) { best = away; found = i; }
    }
    return best == 1000 ? picked : found;
}

/** Once a frame, on the game's thread. */
inline void frame() {
    static bool set = false;
    const bool want = g_walk && g_board;
    if (want == set && !want) return;
    constexpr uint32_t kFlags = 0x802F5D4C; // (the game's flags; nothing in the game itself turns this one on)
    const uint32_t flags = rd32(kFlags), to = want ? flags | 0x08000000u : flags & ~0x08000000u;
    if (to != flags) wr32(kFlags, to);
    set = want;
}

}
