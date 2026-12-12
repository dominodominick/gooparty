# Pretty-print one recompiled function as compact pseudo code with constants resolved.
import re, sys, pickle
from rel import Rel
from funcs import REL, sym, SYM
F, A = pickle.load(open('/home/claude/work/ra/mr001.pkl', 'rb'))
def pp(name, out=print):
    L = F[name]; regs = {}; ea = None; eatxt = None
    i = 0
    # skip the resume switch
    body = []
    skip = False
    for ln in L:
        s = ln.strip()
        if s.startswith('if (wp::g_resume_address'): skip = True; continue
        if skip:
            if s == '}' and body == []: skip = False
            if s.startswith('default:'): continue
            if s == '}': skip = False
            continue
        if s.startswith('[[maybe_unused]]') or s.startswith('WP_ENTER') or s.startswith('c.ps1[') or s.startswith('c.lr = ') or s.startswith('::wp::bgi'): continue
        body.append(s)
    def R(t):
        t = re.sub(r'c\.r\[(\d+)\]', r'r\1', t); t = re.sub(r'c\.f\[(\d+)\]', r'f\1', t)
        t = t.replace('static_cast<float>', '').replace('wp::round_single', '').replace('wp::sign_extend16', 'lo16')
        t = re.sub(r'(0x[0-9a-f]+)u\b', r'\1', t)
        return t
    for s in body:
        m = re.match(r'c\.r\[(\d+)\] = \(\(\(\(g_mr001_bases\[(\d+)\] \+ (0x[0-9a-f]+)u\) \+ 0x8000u\) >> 16\) << 16\);', s)
        if m: regs[int(m.group(1))] = ('hi', int(m.group(2)), int(m.group(3), 16)); continue
        m = re.match(r'c\.r\[(\d+)\] = c\.r\[(\d+)\] \+ wp::sign_extend16\(\(g_mr001_bases\[(\d+)\] \+ (0x[0-9a-f]+)u\) & 0xFFFFu\);', s)
        if m:
            k, off = int(m.group(3)), int(m.group(4), 16); regs[int(m.group(1))] = ('p', k, off)
            st = REL.string(k, off)
            out(f'  r{m.group(1)} = &S{k}[{off:#x}]' + (f'   // "{st.strip()}"' if st else '')); continue
        m = re.match(r'ea = c\.r\[(\d+)\] \+ (0x[0-9a-f]+)u;', s)
        if m:
            r = int(m.group(1)); d = int(m.group(2), 16)
            if d >= 0x80000000: d -= 1 << 32
            b = regs.get(r)
            if b:
                k, off = b[1], b[2] + d; eatxt = f'S{k}[{off:#x}]'; ea = (k, off)
            else:
                eatxt = f'r{r}{d:+#x}' if d else f'r{r}'; ea = None
            continue
        m0 = re.match(r"ea = c\.r\[(\d+)\] \+ wp::sign_extend16\(\(g_mr001_bases\[(\d+)\] \+ (0x[0-9a-f]+)u\) & 0xFFFFu\);", s)
        if m0: k, off = int(m0.group(2)), int(m0.group(3), 16); eatxt = f"S{k}[{off:#x}]"; ea = (k, off); continue
        m = re.match(r"ea = c\.r\[(\d+)\] \+ c\.r\[(\d+)\];", s)
        if m: eatxt = f'r{m.group(1)}+r{m.group(2)}'; ea = None; continue
        mm = re.match(r'c\.([rf])\[(\d+)\] = (.*);', s)
        if mm and int(mm.group(2)) in regs and mm.group(1) == 'r': regs.pop(int(mm.group(2)))
        def mem(kind, tag):
            v = ''
            if ea:
                if kind == 'f32': x = REL.f32(*ea); v = f' /*{x:g}*/' if x is not None else ''
                if kind == 'u32':
                    rl = REL.reloc.get(ea); v = f' /*->{rl}*/' if rl else (f' /*{REL.u32(*ea):#x}*/' if REL.u32(*ea) is not None else '')
            return f'{tag}[{eatxt}]{v}'
        s2 = s
        s2 = re.sub(r'wp::rdf32\(ea\)', lambda _: mem('f32', 'F'), s2)
        s2 = re.sub(r'wp::rdf64\(ea\)', lambda _: mem('f64', 'D'), s2)
        s2 = re.sub(r'wp::rd32\(ea\)', lambda _: mem('u32', 'W'), s2)
        s2 = re.sub(r'wp::rd16\(ea\)', lambda _: mem('u16', 'H'), s2)
        s2 = re.sub(r'wp::rd8\(ea\)', lambda _: mem('u8', 'B'), s2)
        s2 = re.sub(r'wp::wrf32\(ea, (.*)\);', lambda m2: f'F[{eatxt}] = {m2.group(1)};', s2)
        s2 = re.sub(r'wp::wrf64\(ea, (.*)\);', lambda m2: f'D[{eatxt}] = {m2.group(1)};', s2)
        s2 = re.sub(r'wp::wr32\(ea, (.*)\);', lambda m2: f'W[{eatxt}] = {m2.group(1)};', s2)
        s2 = re.sub(r'wp::wr16\(ea, (.*)\);', lambda m2: f'H[{eatxt}] = {m2.group(1)};', s2)
        s2 = re.sub(r'wp::wr8\(ea, (.*)\);', lambda m2: f'B[{eatxt}] = {m2.group(1)};', s2)
        s2 = re.sub(r'^(f_[0-9a-z_]+)\(c\);', r'CALL \1', s2)
        s2 = R(s2)
        if s2.startswith('R_'): continue
        out(('' if s2.startswith('L_') else '  ') + s2)
if __name__ == '__main__':
    for n in sys.argv[1:]: print('====', n); pp(n if n.startswith('f_') else 'f_mr001_' + n)
