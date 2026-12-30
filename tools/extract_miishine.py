#!/usr/bin/env python3
"""Puts the little round highlight the game paints on every Mii into models.json (picture MIIHL), read from a recorded frame.
   python3 tools/extract_miishine.py seg_NNNNN.wft address(hex) frame assets/board-game-island/models.json      (the picture is 32 x 32, grey)"""
import base64, io, json, os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trace'))
import wft, fx; from PIL import Image
for f in wft.frames(sys.argv[1]):
    if f.number < int(sys.argv[3]): continue
    im = fx.picture(f.ram, int(sys.argv[2], 16), 1, 32, 32)
    break
b = io.BytesIO(); Image.fromarray(im).save(b, 'PNG'); J = json.load(open(sys.argv[4])); J['textures']['MIIHL'] = base64.b64encode(b.getvalue()).decode(); json.dump(J, open(sys.argv[4], 'w'), separators=(',', ':')); print(im.shape, im.max())
