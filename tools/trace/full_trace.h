#pragma once
// Full trace (for Party Island): while the game runs, records everything it holds and draws, so any question about it can
// be answered later from the recording. On only when WP_FULL_TRACE names a folder (bgi-trace-run.bat sets D:\trace).
// Every video frame (all stamped with the same frame number):
//   - memory: every 64 byte line of the console's RAM that changed (Windows tracks the written pages; a slow sweep
//     over all of RAM catches anything it could miss), and all of RAM at the start of every file
//   - the graphics command stream: every register, matrix and draw the game sends
//   - sound: the samples the game mixed, and the remotes' speakers
//   - disc reads and other events; and, 15 times a second, a small picture of the screen
// It only reads. If the disk cannot keep up, the game waits: nothing is left out.
// Files: D:\trace\<date>\seg_00000.wft ... (each starts with all of RAM, so each can be read by itself), index.csv.
// A record: 'R','C', u16 kind, u32 frame, u32 raw size, u32 stored size, then the bytes: an LZ4 block, or as they are when
// the two sizes are equal.
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <deque>
#include <filesystem>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace wp::ft {

enum Kind : uint16_t { KeyRam = 1, Frame = 2, Memory = 3, Commands = 4, Sound = 5, Events = 6, Registers = 7, Picture = 8 };

constexpr uint32_t kPage = 4096, kLine = 64;
struct Region { uint32_t base, size; };
// main memory, the second memory, the hardware registers the engine keeps in memory, and the locked cache
constexpr Region kRegions[] = {{0x00000000, 0x01800000}, {0x10000000, 0x04000000}, {0x0C000000, 0x10000}, {0x0D000000, 0x10000}, {0x14000000, 0x4000}};
constexpr int kRegionCount = 5;
constexpr uint32_t kPictureWidth = 320, kPictureHeight = 180;

/** A plain LZ4 block compressor (any LZ4 library reads it). */
inline size_t lz4_block(const uint8_t* in, size_t n, uint8_t* out) {
    static thread_local std::vector<uint32_t> table;
    table.assign(1u << 16, 0);
    uint8_t* o = out;
    size_t at = 0, anchor = 0;
    auto read = [&](size_t i) { uint32_t v; std::memcpy(&v, in + i, 4); return v; };
    auto length = [&](size_t v) { while (v >= 255) { *o++ = 255; v -= 255; } *o++ = static_cast<uint8_t>(v); };
    if (n >= 13) {
        const size_t limit = n - 12, match_end = n - 5;
        size_t misses = 0;
        while (at < limit) {
            uint32_t v = read(at), h = (v * 2654435761u) >> 16;
            size_t ref = table[h];
            table[h] = static_cast<uint32_t>(at + 1);
            if (ref == 0 || at + 1 - ref > 65535 || read(ref - 1) != v) { at += 1 + (misses++ >> 6); continue; }
            ref--;
            misses = 0;
            while (at > anchor && ref > 0 && in[at - 1] == in[ref - 1]) { at--; ref--; }
            size_t end = at + 4, from = ref + 4;
            while (end + 8 <= match_end) {
                uint64_t a, b;
                std::memcpy(&a, in + end, 8); std::memcpy(&b, in + from, 8);
                if (a != b) { size_t same = static_cast<size_t>(__builtin_ctzll(a ^ b)) >> 3; end += same; from += same; goto found; }
                end += 8; from += 8;
            }
            while (end < match_end && in[end] == in[from]) { end++; from++; }
        found:
            size_t literals = at - anchor, match = end - at - 4;
            *o++ = static_cast<uint8_t>((literals >= 15 ? 15 : literals) << 4 | (match >= 15 ? 15 : match));
            if (literals >= 15) length(literals - 15);
            std::memcpy(o, in + anchor, literals); o += literals;
            size_t offset = at - ref;
            *o++ = static_cast<uint8_t>(offset); *o++ = static_cast<uint8_t>(offset >> 8);
            if (match >= 15) length(match - 15);
            at = anchor = end;
        }
    }
    size_t literals = n - anchor;
    *o++ = static_cast<uint8_t>((literals >= 15 ? 15 : literals) << 4);
    if (literals >= 15) length(literals - 15);
    if (literals) std::memcpy(o, in + anchor, literals);
    o += literals;
    return static_cast<size_t>(o - out);
}

struct Chunk {                       // one record on its way to the disk
    uint16_t kind = 0;               // (0: start a new file)
    uint32_t frame = 0;
    std::vector<uint8_t> raw, packed;
    bool done = false;
    std::string index;               // (the frame's line in index.csv, written with its place)
};
struct Item {                        // what the game's threads hand over
    uint16_t kind = Frame;
    uint32_t frame = 0;
    double time = 0;
    uint64_t drawn = 0;
    uint32_t ring_from = 0, ring_to = 0;
    bool restart = false;            // (all of memory, after a pause: starts a new file)
    std::vector<uint32_t> pages;
    std::vector<uint8_t> data, commands, sound;
    std::string events;
    size_t bytes() const { return data.size() + commands.size() + sound.size() + pages.size() * 4 + events.size(); }
};

struct State {
    bool enabled = false;            // the recorder was asked for and could start
    std::atomic<bool> on{false};
    uint8_t* memory = nullptr;
    std::string folder;
    std::chrono::steady_clock::time_point start = std::chrono::steady_clock::now();
    size_t file_limit = size_t{220} << 20, waiting_limit = size_t{1536} << 20;
    uint64_t disk_reserve = uint64_t{8} << 30;

    std::mutex current_lock;         // the frame being gathered
    Item current;
    std::atomic<uint32_t> frame{0};
    uint32_t sweep = 0;

    std::mutex lock;                 // the queues
    std::condition_variable items_ready, chunks_ready, chunk_done, space;
    std::deque<Item> items;
    std::deque<std::shared_ptr<Chunk>> to_pack, to_write;
    size_t waiting = 0;
    bool closing = false, differ_gone = false, writer_gone = false;

    std::vector<uint8_t> shadow[kRegionCount];
    std::vector<uint8_t> last_picture;
    std::atomic<uint64_t> file_bytes{0}, total_bytes{0}, waits{0};
    std::atomic<bool> disk_full{false}, new_file_coming{false}, paused{false}, registers_wanted{false};
};
inline State& state() { static State* s = new State; return *s; } // (never destroyed: threads outlive main)
inline bool on() { return state().on.load(std::memory_order_relaxed); }
inline bool recording() { return on() && !state().paused.load(std::memory_order_relaxed); }
/** (Set when a new file begins: it needs the graphics registers near its start.) */
inline bool wants_registers() { return state().registers_wanted.exchange(false); }

inline void push_u32(std::vector<uint8_t>& v, uint32_t x) { size_t n = v.size(); v.resize(n + 4); std::memcpy(v.data() + n, &x, 4); }

// ---------------------------------------------------------------- the threads behind it
inline void send(std::shared_ptr<Chunk> c) {
    State& s = state();
    std::lock_guard<std::mutex> hold(s.lock);
    s.waiting += c->raw.size();
    if (c->kind == 0 || c->raw.empty()) c->done = true; else s.to_pack.push_back(c);
    s.to_write.push_back(std::move(c));
    s.chunks_ready.notify_all();
    s.chunk_done.notify_all();
}
inline void send(uint16_t kind, uint32_t frame, std::vector<uint8_t> raw, std::string index = {}) {
    auto c = std::make_shared<Chunk>();
    c->kind = kind; c->frame = frame; c->raw = std::move(raw); c->index = std::move(index);
    send(std::move(c));
}

/** All of memory, from the copy the recorder keeps. */
inline void send_key(uint32_t frame) {
    State& s = state();
    for (int r = 0; r < kRegionCount; r++) {
        std::vector<uint8_t> raw;
        raw.reserve(s.shadow[r].size() + 8);
        push_u32(raw, kRegions[r].base); push_u32(raw, kRegions[r].size);
        raw.insert(raw.end(), s.shadow[r].begin(), s.shadow[r].end());
        send(KeyRam, frame, std::move(raw));
    }
}

inline uint8_t* shadow_page(uint32_t page) {
    State& s = state();
    uint32_t at = page * kPage;
    for (int r = 0; r < kRegionCount; r++) if (at >= kRegions[r].base && at - kRegions[r].base < kRegions[r].size) return s.shadow[r].data() + (at - kRegions[r].base);
    return nullptr;
}

/** Works out what changed, frame by frame, in order. */
inline void differ() {
    State& s = state();
    bool first = true;
    while (true) {
        Item it;
        {
            std::unique_lock<std::mutex> hold(s.lock);
            s.items_ready.wait(hold, [&] { return !s.items.empty() || s.closing; });
            if (s.items.empty()) break;
            it = std::move(s.items.front());
            s.items.pop_front();
        }
        const size_t bytes = it.bytes();
        if (it.kind == Picture) {
            std::vector<uint8_t> delta(it.data.size());
            if (s.last_picture.size() != it.data.size()) s.last_picture.assign(it.data.size(), 0);
            for (size_t i = 0; i < delta.size(); i++) delta[i] = static_cast<uint8_t>(it.data[i] ^ s.last_picture[i]);
            s.last_picture = std::move(it.data);
            if (!first) send(Picture, it.frame, std::move(delta));
        } else if (it.kind == Registers) {
            if (!first) send(Registers, it.frame, std::move(it.data));
        } else {
            std::vector<uint8_t> heads, lines;
            uint32_t changed_pages = 0, changed_lines = 0;
            for (size_t i = 0; i < it.pages.size(); i++) {
                uint8_t* old = shadow_page(it.pages[i]);
                const uint8_t* now = it.data.data() + i * kPage;
                if (!old || std::memcmp(old, now, kPage) == 0) continue;
                const uint32_t at = it.pages[i] * kPage;
                uint64_t mask = 0;
                for (uint32_t l = 0; l < kPage / kLine; l++) {
                    const uint32_t a = at + l * kLine;
                    if (std::memcmp(old + l * kLine, now + l * kLine, kLine) == 0) continue;
                    if (a >= it.ring_from && a < it.ring_to) continue; // (the ring the graphics commands go through: they are recorded as commands)
                    mask |= uint64_t{1} << l;
                    size_t n = lines.size();
                    lines.resize(n + kLine);
                    for (uint32_t b = 0; b < kLine; b += 8) {
                        uint64_t x, y;
                        std::memcpy(&x, old + l * kLine + b, 8); std::memcpy(&y, now + l * kLine + b, 8);
                        x ^= y;
                        std::memcpy(lines.data() + n + b, &x, 8);
                        std::memcpy(old + l * kLine + b, &y, 8);
                    }
                    changed_lines++;
                }
                if (!mask) continue;
                changed_pages++;
                push_u32(heads, it.pages[i]); push_u32(heads, static_cast<uint32_t>(mask)); push_u32(heads, static_cast<uint32_t>(mask >> 32));
            }
            // a new file: all of memory as it is now, after this frame's changes
            const bool fresh = first || it.restart || (!s.new_file_coming && s.file_bytes.load() >= s.file_limit);
            if (fresh) {
                s.new_file_coming = true;
                s.registers_wanted = true;
                send(0, it.frame, {});
                s.last_picture.clear();
                send_key(it.frame);
                first = false;
            }
            char line[256];
            std::snprintf(line, sizeof line, "%u,%.6f,%llu,%u,%u,%u,%u,%u,%u", it.frame, it.time, static_cast<unsigned long long>(it.drawn), static_cast<unsigned>(it.pages.size()), changed_pages, changed_lines,
                          static_cast<unsigned>(it.commands.size()), static_cast<unsigned>(it.sound.size()), static_cast<unsigned>(it.events.size()));
            std::vector<uint8_t> about(20);
            std::memcpy(about.data(), &it.time, 8); std::memcpy(about.data() + 8, &it.drawn, 8); const uint32_t key = fresh ? 1 : 0; std::memcpy(about.data() + 16, &key, 4);
            send(Frame, it.frame, std::move(about), line);
            if (!fresh && changed_pages) {
                std::vector<uint8_t> raw;
                raw.reserve(4 + heads.size() + lines.size());
                push_u32(raw, changed_pages);
                raw.insert(raw.end(), heads.begin(), heads.end());
                raw.insert(raw.end(), lines.begin(), lines.end());
                send(Memory, it.frame, std::move(raw));
            }
            if (!it.commands.empty()) send(Commands, it.frame, std::move(it.commands));
            if (!it.sound.empty()) send(Sound, it.frame, std::move(it.sound));
            if (!it.events.empty()) send(Events, it.frame, std::vector<uint8_t>(it.events.begin(), it.events.end()));
        }
        std::lock_guard<std::mutex> hold(s.lock);
        s.waiting -= bytes;
        s.space.notify_all();
    }
    std::lock_guard<std::mutex> hold(s.lock);
    s.differ_gone = true;
    s.chunks_ready.notify_all();
    s.chunk_done.notify_all();
}

inline void packer() {
    State& s = state();
    while (true) {
        std::shared_ptr<Chunk> c;
        {
            std::unique_lock<std::mutex> hold(s.lock);
            s.chunks_ready.wait(hold, [&] { return !s.to_pack.empty() || s.differ_gone; });
            if (s.to_pack.empty()) return;
            c = std::move(s.to_pack.front());
            s.to_pack.pop_front();
        }
        std::vector<uint8_t> out(c->raw.size() + c->raw.size() / 255 + 32);
        out.resize(lz4_block(c->raw.data(), c->raw.size(), out.data()));
        std::lock_guard<std::mutex> hold(s.lock);
        if (out.size() < c->raw.size()) c->packed = std::move(out);
        c->done = true;
        s.chunk_done.notify_all();
    }
}

inline uint64_t free_space(const std::string& folder) {
    std::error_code e;
    auto space = std::filesystem::space(folder, e);
    return e ? ~uint64_t{0} : static_cast<uint64_t>(space.available);
}

inline void writer() {
    State& s = state();
    std::FILE* file = nullptr;
    std::FILE* index = std::fopen((s.folder + "/index.csv").c_str(), "wb");
    if (index) std::fputs("frame,seconds,drawn,written_pages,changed_pages,changed_lines,command_bytes,sound_bytes,event_bytes,file,offset\n", index);
    std::vector<char> buffer(4u << 20);
    int number = -1;
    uint64_t offset = 0, frames = 0;
    while (true) {
        std::shared_ptr<Chunk> c;
        {
            std::unique_lock<std::mutex> hold(s.lock);
            s.chunk_done.wait(hold, [&] { return (!s.to_write.empty() && s.to_write.front()->done) || (s.to_write.empty() && s.differ_gone); });
            if (s.to_write.empty()) break;
            c = std::move(s.to_write.front());
            s.to_write.pop_front();
        }
        const size_t raw = c->raw.size();
        if (c->kind == 0) {
            if (file) std::fclose(file);
            char name[32];
            std::snprintf(name, sizeof name, "/seg_%05d.wft", ++number);
            file = std::fopen((s.folder + name).c_str(), "wb");
            offset = 0;
            s.file_bytes = 0;
            s.new_file_coming = false;
            if (file) { std::setvbuf(file, buffer.data(), _IOFBF, buffer.size()); std::fwrite("WFT1", 1, 4, file); offset = 4; }
            if (index) std::fflush(index);
        } else if (file && !s.disk_full) {
            const std::vector<uint8_t>& body = c->packed.empty() ? c->raw : c->packed;
            uint32_t head[4] = {0x4352u | static_cast<uint32_t>(c->kind) << 16, c->frame, static_cast<uint32_t>(raw), static_cast<uint32_t>(body.size())};
            bool ok = std::fwrite(head, 4, 4, file) == 4 && std::fwrite(body.data(), 1, body.size(), file) == body.size();
            if (index && !c->index.empty()) std::fprintf(index, "%s,%d,%llu\n", c->index.c_str(), number, static_cast<unsigned long long>(offset));
            offset += 16 + body.size();
            s.file_bytes += 16 + body.size();
            s.total_bytes += 16 + body.size();
            if (c->kind == Frame && ++frames % 120 == 0) {
                std::fflush(file);
                if (index) std::fflush(index);
                if (free_space(s.folder) < s.disk_reserve) ok = false;
            }
            if (!ok) { s.disk_full = true; s.on = false; }
        }
        c.reset();
        std::lock_guard<std::mutex> hold(s.lock);
        s.waiting -= raw;
        s.space.notify_all();
    }
    if (file) std::fclose(file);
    if (index) std::fclose(index);
    std::lock_guard<std::mutex> hold(s.lock);
    s.writer_gone = true;
    s.space.notify_all();
}

// ---------------------------------------------------------------- what the engine calls
/** The console's memory: ordinary memory, or (recording) memory whose written pages Windows tracks. */
inline uint8_t* allocate(size_t size) {
    State& s = state();
    const char* where = std::getenv("WP_FULL_TRACE");
    if (!where || !*where) return static_cast<uint8_t*>(std::calloc(size, 1));
#ifdef _WIN32
    uint8_t* memory = static_cast<uint8_t*>(VirtualAlloc(nullptr, size, MEM_RESERVE | MEM_COMMIT | MEM_WRITE_WATCH, PAGE_READWRITE));
#else
    uint8_t* memory = static_cast<uint8_t*>(std::calloc(size, 1));
#endif
    if (!memory) return static_cast<uint8_t*>(std::calloc(size, 1));
    if (const char* mb = std::getenv("WP_FULL_TRACE_FILE_MB")) s.file_limit = static_cast<size_t>(std::atoi(mb)) << 20;
    char stamp[40];
    std::time_t now = std::time(nullptr);
    std::strftime(stamp, sizeof stamp, "%Y-%m-%d_%H-%M-%S", std::localtime(&now));
    s.folder = std::string(where) + "/" + stamp;
    std::error_code failed;
    std::filesystem::create_directories(s.folder, failed);
    std::FILE* probe = std::fopen((s.folder + "/index.csv").c_str(), "wb");
    if (!probe) {
#ifdef _WIN32
        MessageBoxA(nullptr, ("The trace can't write to " + s.folder + ".\nThe game will run, but nothing is recorded.").c_str(), "Wii Party trace", MB_OK | MB_ICONWARNING);
#endif
        return memory;
    }
    std::fclose(probe);
    for (int r = 0; r < kRegionCount; r++) s.shadow[r].assign(kRegions[r].size, 0);
    s.memory = memory;
    s.enabled = true;
    s.start = std::chrono::steady_clock::now();
    unsigned cores = std::thread::hardware_concurrency(), packers = cores >= 8 ? 4 : cores >= 6 ? 3 : 2;
    std::thread(differ).detach();
    for (unsigned i = 0; i < packers; i++) std::thread(packer).detach();
    std::thread(writer).detach();
    s.on = true;
    return memory;
}

inline void add_page(Item& it, uint32_t page) {
    size_t n = it.data.size();
    it.pages.push_back(page);
    it.data.resize(n + kPage);
    std::memcpy(it.data.data() + n, state().memory + size_t{page} * kPage, kPage);
}

inline void hand_over(Item it) {
    State& s = state();
    std::unique_lock<std::mutex> hold(s.lock);
    if (s.waiting > s.waiting_limit) { s.waits++; s.space.wait(hold, [&] { return s.waiting <= s.waiting_limit || s.closing || s.writer_gone; }); }
    if (s.closing) return;
    s.waiting += it.bytes();
    s.items.push_back(std::move(it));
    s.items_ready.notify_one();
}

/** Once every video frame, on the game's own thread: what was written since the last. (wanted false: a pause. Frames are
 *  still counted, so the numbers and the clock stay true, and recording starts again in a new file.) */
inline uint32_t frame_end(uint64_t drawn, bool wanted = true) {
    State& s = state();
    if (!on()) return 0;
    if (s.paused && !wanted) { ++s.frame; return 0; }
    const bool restart = s.paused.exchange(!wanted);
    Item it;
    {
        std::lock_guard<std::mutex> hold(s.current_lock);
        std::swap(it, s.current);
        s.current.ring_from = it.ring_from; s.current.ring_to = it.ring_to;
    }
    it.frame = ++s.frame;
    it.drawn = drawn;
    it.time = std::chrono::duration<double>(std::chrono::steady_clock::now() - s.start).count();
    static size_t usual = size_t{4} << 20;
    it.data.reserve(usual + usual / 4);
    it.restart = restart;
    if (it.frame == 1 || restart) {
#ifdef _WIN32
        ResetWriteWatch(s.memory, kRegions[4].base + kRegions[4].size); // (first, so whatever is written during the copy comes with the next frame)
#endif
        for (const Region& r : kRegions) for (uint32_t at = 0; at < r.size; at += kPage) add_page(it, (r.base + at) / kPage);
    } else {
#ifdef _WIN32
        static std::vector<PVOID> found(0x05800000 / kPage + 64);
        for (const Region& r : kRegions) {
            ULONG_PTR count = found.size();
            DWORD grain = 0;
            if (GetWriteWatch(WRITE_WATCH_FLAG_RESET, s.memory + r.base, r.size, found.data(), &count, &grain) != 0) continue;
            for (ULONG_PTR i = 0; i < count; i++) add_page(it, static_cast<uint32_t>((static_cast<uint8_t*>(found[i]) - s.memory) / kPage));
        }
#else
        for (const Region& r : kRegions) for (uint32_t at = 0; at < r.size; at += kPage) add_page(it, (r.base + at) / kPage);
#endif
        for (int i = 0; i < 64; i++) { // (the sweep)
            uint32_t at = s.sweep * kPage;
            for (const Region& r : kRegions) { if (at < r.size) { add_page(it, (r.base + at) / kPage); break; } at -= r.size; }
            if (++s.sweep >= 0x05824000 / kPage) s.sweep = 0;
        }
        usual = it.data.size();
    }
    const uint32_t frame = it.frame;
    hand_over(std::move(it));
    return frame;
}

inline void commands(const uint8_t* data, size_t size) {
    if (!recording()) return;
    State& s = state();
    std::lock_guard<std::mutex> hold(s.current_lock);
    s.current.commands.insert(s.current.commands.end(), data, data + size);
}
inline void command_ring(uint32_t from, uint32_t to) {
    if (!recording()) return;
    State& s = state();
    std::lock_guard<std::mutex> hold(s.current_lock);
    s.current.ring_from = from; s.current.ring_to = to;
}
/** source: 0 the console's stereo output, 1 + n the speaker of remote n. */
inline void sound(uint32_t source, const int16_t* samples, size_t values, uint32_t rate) {
    if (!recording() || !values) return;
    State& s = state();
    std::lock_guard<std::mutex> hold(s.current_lock);
    std::vector<uint8_t>& v = s.current.sound;
    push_u32(v, source); push_u32(v, rate); push_u32(v, static_cast<uint32_t>(values));
    size_t n = v.size();
    v.resize(n + values * 2);
    std::memcpy(v.data() + n, samples, values * 2);
}
inline void event(const char* format, ...) {
    if (!recording()) return;
    char line[700];
    va_list a; va_start(a, format); std::vsnprintf(line, sizeof line, format, a); va_end(a);
    State& s = state();
    std::lock_guard<std::mutex> hold(s.current_lock);
    s.current.events += line;
    s.current.events += '\n';
}
/** The graphics chip's registers after this frame's commands (sent now and then, so a file can be read by itself). */
inline void registers(uint32_t frame, std::vector<uint8_t> raw) {
    if (!on()) return;
    Item it; it.kind = Registers; it.frame = frame; it.data = std::move(raw);
    hand_over(std::move(it));
}
/** The screen, made small (16 bit colour: red 5, green 6, blue 5). Pixels: blue in the lowest byte, as read_frame gives them. */
inline void picture(uint32_t frame, const uint32_t* pixels, uint32_t width, uint32_t height) {
    if (!on() || width < 2 || height < 2) return;
    Item it; it.kind = Picture; it.frame = frame;
    it.data.resize(size_t{kPictureWidth} * kPictureHeight * 2);
    for (uint32_t y = 0; y < kPictureHeight; y++) for (uint32_t x = 0; x < kPictureWidth; x++) {
        const uint32_t x0 = x * width / kPictureWidth, y0 = y * height / kPictureHeight, x1 = x0 + 1 < width ? x0 + 1 : x0, y1 = y0 + 1 < height ? y0 + 1 : y0;
        const uint32_t p[4] = {pixels[y0 * width + x0], pixels[y0 * width + x1], pixels[y1 * width + x0], pixels[y1 * width + x1]};
        uint32_t c[3] = {0, 0, 0};
        for (uint32_t q : p) for (int k = 0; k < 3; k++) c[k] += (q >> (8 * k)) & 255;
        const uint16_t v = static_cast<uint16_t>((c[2] >> 5) << 11 | (c[1] >> 4) << 5 | (c[0] >> 5));
        std::memcpy(it.data.data() + (size_t{y} * kPictureWidth + x) * 2, &v, 2);
    }
    hand_over(std::move(it));
}

/** For the window's title. */
inline std::string status() {
    State& s = state();
    if (!s.enabled) return {};
    char text[120];
    const double gb = static_cast<double>(s.total_bytes.load()) / 1e9;
    if (s.disk_full) std::snprintf(text, sizeof text, " | TRACE STOPPED: the disk is full (%.1f GB saved)", gb);
    else {
        size_t waiting; { std::lock_guard<std::mutex> hold(s.lock); waiting = s.waiting; }
        std::snprintf(text, sizeof text, " | %s %.2f GB, %.0f MB waiting", s.paused ? "NOT RECORDING," : "RECORDING", gb, static_cast<double>(waiting) / 1e6);
    }
    return text;
}

/** The game is closing: everything gathered so far goes to the disk first. */
inline void finish() {
    State& s = state();
    if (!s.enabled) return;
    s.on = false;
    std::unique_lock<std::mutex> hold(s.lock);
    s.closing = true;
    s.items_ready.notify_all();
    s.space.notify_all();
    s.space.wait(hold, [&] { return s.writer_gone; });
}

}
