"""Reads the full trace (engine/include/wp/full_trace.h in the recomp): seg_*.wft files.

  for rec in records(path): rec.kind, rec.frame, rec.data()
  for frame in frames(path, want=...): frame.number, .time, .drawn, .ram (Ram), .commands, .sound, .events, .registers, .picture

Every file starts with all of the console's RAM, so any file can be read by itself.
"""
import struct
import lz4.block
import numpy as np

KEY, FRAME, MEMORY, COMMANDS, SOUND, EVENTS, REGISTERS, PICTURE = range(1, 9)
REGIONS = [(0x00000000, 0x01800000), (0x10000000, 0x04000000), (0x0C000000, 0x10000), (0x0D000000, 0x10000), (0x14000000, 0x4000)]


class Record:
    __slots__ = ('kind', 'frame', 'raw', 'stored', 'at', 'file')

    def data(self):
        self.file.seek(self.at)
        b = self.file.read(self.stored)
        return b if self.stored == self.raw else lz4.block.decompress(b, uncompressed_size=self.raw)


def records(path):
    f = open(path, 'rb')
    assert f.read(4) == b'WFT1', 'not a trace file'
    at = 4
    f.seek(0, 2); size = f.tell()
    while at + 16 <= size:
        f.seek(at)
        magic, kind, frame, raw, stored = struct.unpack('<HHIII', f.read(16))
        if magic != 0x4352 or at + 16 + stored > size: break  # (cut short: the game was killed while writing)
        r = Record(); r.kind, r.frame, r.raw, r.stored, r.at, r.file = kind, frame, raw, stored, at + 16, f
        yield r
        at += 16 + stored


class Ram:
    """The console's memory at one frame. Addresses as the game uses them (0x80000000..., 0x90000000...)."""
    def __init__(self): self.mem = [np.zeros(s, np.uint8) for _, s in REGIONS]

    def place(self, a):
        a = 0x14000000 + (a & 0x3FFF) if a >> 28 == 0xE else a & 0x1FFFFFFF
        for m, (b, s) in zip(self.mem, REGIONS):
            if b <= a < b + s: return m, a - b
        raise IndexError(hex(a))

    def bytes(self, a, n): m, o = self.place(a); return m[o:o + n].tobytes()
    def u8(self, a): return self.bytes(a, 1)[0]
    def u16(self, a): return struct.unpack('>H', self.bytes(a, 2))[0]
    def u32(self, a): return struct.unpack('>I', self.bytes(a, 4))[0]
    def s32(self, a): return struct.unpack('>i', self.bytes(a, 4))[0]
    def f32(self, a): return struct.unpack('>f', self.bytes(a, 4))[0]
    def floats(self, a, n): return struct.unpack('>%df' % n, self.bytes(a, 4 * n))
    def text(self, a, n=64): return self.bytes(a, n).split(b'\0')[0].decode('latin1')

    def apply(self, data):
        n = struct.unpack_from('<I', data)[0]
        heads = np.frombuffer(data, '<u4', n * 3, 4).reshape(n, 3)
        at = 4 + 12 * n
        body = np.frombuffer(data, np.uint8, len(data) - at, at).reshape(-1, 64)
        bits = np.unpackbits(heads[:, 1:].copy().view(np.uint8).reshape(n, 8), axis=1, bitorder='little').astype(bool)
        page, line = np.nonzero(bits)
        address = heads[page, 0].astype(np.int64) * 4096 + line * 64
        for m, (b, s) in zip(self.mem, REGIONS):
            pick = (address >= b) & (address < b + s)
            if pick.any(): m.reshape(-1, 64)[(address[pick] - b) // 64] ^= body[pick]


class Frame: pass


def frames(path, memory=True):
    """The frames of one file, in order. (frame.ram is one object, changed from frame to frame: copy what you keep.)"""
    ram = Ram(); now = None; pictures = {}; registers = {}; last = None
    for r in records(path):
        if r.kind == KEY:
            if memory:
                d = r.data(); b, s = struct.unpack_from('<II', d)
                ram.mem[[x[0] for x in REGIONS].index(b)][:] = np.frombuffer(d, np.uint8, s, 8)
            continue
        if r.kind == PICTURE:
            d = np.frombuffer(r.data(), np.uint8); last = d.copy() if last is None else last ^ d
            pictures[r.frame] = last
            continue
        if r.kind == REGISTERS: registers[r.frame] = r.data(); continue
        if r.kind == FRAME:
            if now: yield now
            now = Frame(); now.number = r.frame; now.time, now.drawn, now.key = struct.unpack('<dQI', r.data())
            now.ram = ram; now.commands = now.sound = b''; now.events = ''; now.pictures = pictures; now.registers = registers
        elif r.kind == MEMORY and memory: ram.apply(r.data())
        elif r.kind == COMMANDS: now.commands = r.data()
        elif r.kind == SOUND: now.sound = r.data()
        elif r.kind == EVENTS: now.events = r.data().decode('utf8', 'replace')
    if now: yield now


def picture_rgb(data):
    v = np.asarray(data, np.uint8).view('<u2').reshape(180, 320).astype(np.uint32)
    return np.stack([(v >> 11) * 255 // 31, ((v >> 5) & 63) * 255 // 63, (v & 31) * 255 // 31], -1).astype(np.uint8)
