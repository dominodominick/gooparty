import sys, json; import os; sys.path.insert(0, os.path.dirname(__file__))
from brres import brres, be, group
from chr0 import herm
def keys_at(d, o):
    n = be('H', d, o)[0]
    return [be('fff', d, o + 8 + 12 * k) for k in range(n)]
def sample(keys, f):
    if not isinstance(keys, list): return keys
    if f <= keys[0][0]: return keys[0][1]
    for a, b in zip(keys, keys[1:]):
        if a[0] <= f <= b[0]: return herm(a[0], a[1], a[2], b[0], b[1], b[2], f)
    return keys[-1][1]
def cameras(path):
    d = open(path, 'rb').read(); R = brres(d)
    name, s = next(iter(R['AnmScn(NW4R)'].items()))
    frames = be('H', d, s + 0x34)[0]
    folders = dict(group(d, s + be('i', d, s + 0x10)[0]))
    out = {'frames': frames, 'cams': {}}
    if 'Cameras(NW4R)' not in folders and 'Cameras' not in folders: print(list(folders)); return out
    for cn, co in group(d, folders.get('Cameras(NW4R)') or folders['Cameras']):
        proj, f1, f2, ud = be('iHHi', d, co + 0x14)
        def fld(off, bit):
            if f1 & bit: return be('f', d, co + off)[0]
            rel = be('i', d, co + off)[0]; return keys_at(d, co + off + rel)
        F = {'px': fld(0x20, 0x2), 'py': fld(0x24, 0x4), 'pz': fld(0x28, 0x8), 'fovy': fld(0x54, 0x80),
             'ax': fld(0x44, 0x200), 'ay': fld(0x48, 0x400), 'az': fld(0x4C, 0x800), 'twist': fld(0x50, 0x1000),
             'rx': fld(0x38, 0x2000), 'ry': fld(0x3C, 0x4000), 'rz': fld(0x40, 0x8000)}
        out['cams'][cn] = {'proj': proj, 'flags1': hex(f1), 'flags2': f2, 'F': F}
    return out
if __name__ == '__main__':
    for p in sys.argv[1:]:
        o = cameras(p); print(p, 'frames', o['frames'])
        for cn, c in o['cams'].items():
            print(' ', cn, c['proj'], c['flags1'], c['flags2'])
            for k, v in c['F'].items(): print('    ', k, v if not isinstance(v, list) else f'{len(v)} keys {v[:3]}...{v[-1:]}')
