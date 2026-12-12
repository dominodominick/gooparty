# Parse the recompiled module into functions and resolve section constants.
import re, glob, os, json, pickle
from rel import Rel
SRC = '/mnt/user-data/uploads/WiiPartyRecomp/build/wiiparty/generated/modules/mr001'
REL = Rel('/mnt/user-data/uploads/WiiPartyRecomp/build/wiiparty/rel/mr001.rel')
SYM = 1 << 28
FN = re.compile(r'^void (f_[0-9a-z_]+)\(wp::Cpu& c\) \{')
def load():
    funcs = {}
    for p in sorted(glob.glob(SRC + '/mr001_0*.cpp')):
        cur = None
        for line in open(p):
            m = FN.match(line)
            if m: cur = m.group(1); funcs[cur] = []; continue
            if cur is None: continue
            if line.startswith('}'): cur = None; continue
            funcs[cur].append(line.rstrip())
    return funcs
def ev(expr):
    e = re.sub(r'g_mr001_bases\[(\d+)\]', lambda m: str(int(m.group(1)) * SYM), expr)
    e = e.replace('wp::sign_extend16', 'se16').replace('u)', ')').replace('u ', ' ').replace('u;', ';')
    e = re.sub(r'(0x[0-9a-f]+)u', r'\1', e)
    return eval(e, {'se16': lambda v: (v & 0xffff) - 0x10000 if v & 0x8000 else v & 0xffff})
def sym(v):
    if v is None: return None
    k, off = divmod(v & 0xffffffff, SYM)
    return (k, off) if 1 <= k <= 6 else None
ASSIGN_R = re.compile(r'^\s*c\.r\[(\d+)\] = (.*);$')
EA = re.compile(r'^\s*ea = c\.r\[(\d+)\] \+ (0x[0-9a-f]+)u;$')
EAX = re.compile(r'^\s*ea = c\.r\[(\d+)\] \+ c\.r\[(\d+)\];$')
LF = re.compile(r'c\.f\[(\d+)\] = (?:wp::round_single\()?wp::rdf(32|64)\(ea\)')
LW = re.compile(r'c\.r\[(\d+)\] = wp::rd32\(ea\)')
CALL = re.compile(r'\b(f_[0-9a-z_]+)\(c\);')
def analyse(lines):
    regs = {}; ea = None; out = {'calls': [], 'strs': [], 'floats': [], 'ptrs': [], 'icalls': 0, 'n': len(lines)}
    for ln in lines:
        m = EA.match(ln)
        if m:
            b = regs.get(int(m.group(1))); ea = (b + int(m.group(2), 16)) if b is not None else None
            if ea is not None and ea >= 1 << 31: ea -= 1 << 32
            continue
        if EAX.match(ln): ea = None; continue
        m = LF.search(ln)
        if m:
            s = sym(ea)
            if s and s[0] in (4, 5): out['floats'].append((s, REL.f32(*s) if m.group(2) == '32' else None))
            continue
        m = LW.search(ln)
        if m:
            s = sym(ea); r = int(m.group(1))
            regs.pop(r, None)
            if s and s in REL.reloc:
                tgt = REL.reloc[s]; out['ptrs'].append((s, tgt))
            continue
        m = ASSIGN_R.match(ln)
        if m:
            r = int(m.group(1)); ex = m.group(2)
            try:
                if 'g_mr001_bases' in ex or re.fullmatch(r'c\.r\[\d+\] \+ wp::sign_extend16\(\(g_mr001_bases.*', ex) or re.fullmatch(r'0x[0-9a-f]+u', ex):
                    ex2 = re.sub(r'c\.r\[(\d+)\]', lambda mm: str(regs[int(mm.group(1))]), ex)
                    v = ev(ex2); regs[r] = v
                    s = sym(v)
                    if s:
                        st = REL.string(*s)
                        if st: out['strs'].append(st)
                else:
                    mm = re.fullmatch(r'c\.r\[(\d+)\] \+ (0x[0-9a-f]+)u', ex)
                    if mm and int(mm.group(1)) in regs and sym(regs[int(mm.group(1))]):
                        v = regs[int(mm.group(1))] + int(mm.group(2), 16); v &= 0xffffffff; regs[r] = v
                        s = sym(v); st = REL.string(*s) if s else None
                        if st: out['strs'].append(st)
                    else: regs.pop(r, None)
            except Exception: regs.pop(r, None)
            continue
        m = CALL.search(ln)
        if m: out['calls'].append(m.group(1)); continue
        if 'wp::call(' in ln: out['icalls'] += 1
    return out
if __name__ == '__main__':
    F = load(); A = {k: analyse(v) for k, v in F.items()}
    pickle.dump((F, A), open('/home/claude/work/ra/mr001.pkl', 'wb'))
    print(len(F), sum(len(a['strs']) for a in A.values()), sum(len(a['floats']) for a in A.values()))
