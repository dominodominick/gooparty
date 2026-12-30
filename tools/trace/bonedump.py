"""python3 tools/trace/bonedump.py out.json first last seg_00253.z ...   (scene files made with with_bones=True) -> one line a Mii a frame, for bonecheck.mjs"""
import json, pickle, sys, zlib
o = open(sys.argv[1], 'w'); a, b = int(sys.argv[2]), int(sys.argv[3])
for p in sys.argv[4:]:
    s = pickle.loads(zlib.decompress(open(p, 'rb').read()))
    for f, B in zip(s['frames'], s['bones']):
        if a <= f[0] <= b:
            for k, v in f[3].items():
                if v[12] and k in B: o.write(json.dumps(dict(f=f[0], p=k, c=v[12], b={n: [round(x, 4) for x in m] for n, m in B[k].items()}), separators=(',', ':')) + '\n')
