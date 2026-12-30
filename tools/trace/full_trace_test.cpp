#include "wp/full_trace.h"
#include <random>
using namespace wp;
static uint64_t h(const uint8_t* m) { uint64_t x = 1469598103934665603ull; for (auto& r : ft::kRegions) for (uint32_t i = 0; i < r.size; i += 8) { uint64_t v; memcpy(&v, m + r.base + i, 8); x = (x ^ v) * 1099511628211ull; } return x; }
int main(int argc, char** argv) {
  int n = atoi(argv[1]), check = atoi(argv[2]), dirty = atoi(argv[3]);
  if (argc > 4) ft::state().waiting_limit = size_t(atoi(argv[4])) << 20;
  uint8_t* m = ft::allocate(0x14004000); std::mt19937 g(5);
  for (uint32_t i = 0; i < 0x01800000; i += 4) { uint32_t v = (i / 4096) % 3 ? 0 : g(); memcpy(m + i, &v, 4); }
  std::FILE* f = std::fopen("sums.txt", "w"); double worst = 0, sum = 0;
  for (int k = 1; k <= n; k++) {
    for (int p = 0; p < dirty; p++) { auto& r = ft::kRegions[g() % 50 == 0 ? 2 + g() % 3 : g() % 2]; uint32_t a = r.base + (g() % (r.size / 4096)) * 4096; if (p % 3 == 0 && r.size > 0x10000) a = r.base + p * 4096; int c = 1 + g() % 40; for (int i = 0; i < c; i++) { float v = float(g()) / 7e8f; memcpy(m + a + (g() % 1024) * 4, &v, 4); } }
    std::vector<uint8_t> cmd(1000 + g() % 60000); for (size_t i = 0; i < cmd.size(); i++) cmd[i] = uint8_t(i * k / 7); ft::commands(cmd.data(), cmd.size()); if (k > 40 && k <= 70) cmd.clear();
    int16_t pcm[1066]; for (int i = 0; i < 1066; i++) pcm[i] = int16_t(i * k); ft::sound(0, pcm, 1066, 32000);
    if (k % 10 == 0) ft::event("disc file%d", k);
    auto t = std::chrono::steady_clock::now(); uint32_t fr = ft::frame_end(k, !(k >= 40 && k < 70)); if (k == 40 || k == 70) std::printf("%d -> %u\n", k, fr); double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count(); if (k > 5) { worst = std::max(worst, ms); sum += ms; }
    if (fr % 30 == 1) ft::registers(fr, std::vector<uint8_t>(18000, uint8_t(k)));
    if (fr % 2 == 0) { std::vector<uint32_t> px(1280 * 720); for (size_t i = 0; i < px.size(); i++) px[i] = uint32_t(i / 1280 * 255 / 720) | (k % 256) << 8 | 0xff000000; ft::picture(fr, px.data(), 1280, 720); }
    if (check && fr) std::fprintf(f, "%u %016llx %u\n", fr, (unsigned long long)h(m), (unsigned)cmd.size());
    if (!check) std::this_thread::sleep_for(std::chrono::milliseconds(10));
  }
  std::fclose(f); auto t = std::chrono::steady_clock::now(); ft::finish();
  std::printf("frame_end avg %.2f ms worst %.2f; flush %.2f s; waits %llu; %.1f MB%s\n", sum / (n - 5), worst, std::chrono::duration<double>(std::chrono::steady_clock::now() - t).count(), (unsigned long long)ft::state().waits.load(), ft::state().total_bytes.load() / 1e6, ft::status().c_str());
  std::_Exit(0);
}
