import struct
class Rel:
    def __init__(s, path):
        d = s.d = open(path, 'rb').read()
        (s.id, _, _, nsec, secoff, _, _, s.ver, s.bss, relOff, impOff, impSize) = struct.unpack('>IIIIIIIIIIII', d[:48])
        s.secs = []
        for i in range(nsec):
            o, sz = struct.unpack('>II', d[secoff + 8 * i: secoff + 8 * i + 8])
            s.secs.append((o & ~1, sz, bool(o & 1)))
        s.reloc = {}  # (sec, off) -> (module, sec, addend, type)
        for i in range(impSize // 8):
            mod, off = struct.unpack('>II', d[impOff + 8 * i: impOff + 8 * i + 8])
            p = off; cur_sec = None; pos = 0
            while True:
                o, t, sec, add = struct.unpack('>HBBI', d[p:p + 8]); p += 8
                if t == 203: break
                if t == 202: cur_sec = sec; pos = 0; continue
                pos += o
                if t == 201: continue
                s.reloc[(cur_sec, pos)] = (mod, sec, add, t)
    def sec_bytes(s, k):
        o, sz, _ = s.secs[k]
        return s.d[o:o + sz] if o else None
    def f32(s, k, off):
        b = s.sec_bytes(k)
        if b is None or off + 4 > len(b): return None
        return struct.unpack('>f', b[off:off + 4])[0]
    def u32(s, k, off):
        b = s.sec_bytes(k)
        if b is None or off + 4 > len(b): return None
        return struct.unpack('>I', b[off:off + 4])[0]
    def string(s, k, off):
        b = s.sec_bytes(k)
        if b is None or off >= len(b): return None
        e = b.find(b'\0', off)
        if e < 0 or e - off < 2 or e - off > 120: return None
        t = b[off:e]
        if all(32 <= c < 127 or c in (9, 10) for c in t): return t.decode()
        return None
