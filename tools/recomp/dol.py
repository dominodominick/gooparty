import struct
class Dol:
    def __init__(s, p='/mnt/user-data/uploads/WiiPartyRecomp/games/wiiparty/extracted/sys/main.dol'):
        d = s.d = open(p, 'rb').read()
        offs = struct.unpack('>18I', d[0:72]); addrs = struct.unpack('>18I', d[72:144]); sizes = struct.unpack('>18I', d[144:216])
        s.secs = [(a, o, z) for a, o, z in zip(addrs, offs, sizes) if z]
        s.bss = struct.unpack('>II', d[216:224])
    def u32(s, a):
        for base, o, z in s.secs:
            if base <= a < base + z: return struct.unpack('>I', s.d[o + a - base:o + a - base + 4])[0]
        return None
    def f32(s, a):
        v = s.u32(a); return None if v is None else struct.unpack('>f', struct.pack('>I', v))[0]
