# (tools/trace: makes a small extract of every recording file: players, models, clips, pictures)
# reads each recording file that has fully arrived, keeps a small extract, deletes the copy
import sys,os,time,struct,pickle,csv,numpy as np
sys.path.insert(0,'/home/claude/v18/party-island/tools/trace'); import wft
D='/mnt/user-data/uploads/trace/2026-12-29_21-47-46/'; O='/home/claude/work/cov/x/'; os.makedirs(O,exist_ok=True)
me,of=int(sys.argv[1]),int(sys.argv[2])
sizes=eval(open('/home/claude/work/cov/minsize.txt').read())
CH=(0x8020f838,0x8020f7f0)
def players(r):
    w=r.mem[0].view('>u4').astype(np.int64); k=len(w)-0x100
    ok=(w[:k]>0x80000000)&(w[2:k+2]==w[:k]+0xc)&(w[4:k+4]==w[:k]+0x20)&(w[0x17:k+0x17]==w[:k]+0x34)&(w[0x68:k+0x68]==w[:k]+0x54)
    return [0x80000000+int(i)*4 for i in np.nonzero(ok)[0]]
def scan(r):
    out=[]
    for i,b in ((0,0x80000000),(1,0x90000000)):
        w=r.mem[i].view('>u4')
        for k in np.nonzero((w==0x8020ff20)|(w==0x8020fd18))[0]:
            a=b+int(k)*4
            try:
                m=r.u32(a+0xe8)
                if r.bytes(m,4)!=b'MDL0': continue
                chrs=[]
                for o in range(0xec,0x140,4):
                    p=r.u32(a+o)
                    if 0x80000000<=p<0x94000000 and r.u32(p) in CH: chrs.append(o)
                out.append((a,r.text(m+r.s32(m+0x48)),0x124))
            except Exception: pass
    return out
def one(s):
    p=D+'seg_%05d.wft'%s; X={'seg':s,'players':[],'pf':[],'anim':[],'models':[],'pics':{},'frames':[]}
    last=None
    for r in wft.records(p):
        if r.kind==8:
            d=np.frombuffer(r.data(),np.uint8); last=d if last is None else last^d
            if r.frame%12==0: X['pics'][r.frame]=wft.lz4.block.compress(last.tobytes(),store_size=False)
    n=0; mods=[]; pl=[]; prev={}; pp={}; names={}
    for f in wft.frames(p):
        r=f.ram; X['frames'].append((f.number,round(f.time,3)))
        if n%90==0:
            mods=scan(r); pl=players(r); X['models'].append((f.number,[(a,m) for a,m,_ in mods]))
        n+=1
        for q in pl:
            try:
                nd=r.u32(q+0x2e8); v=(r.s32(q+0x2dc),nd,r.s32(q+0x2fc),r.s32(q+0x300),r.s32(q+0x318),r.u32(q+0x5c+0x54))+tuple(round(x,1) for x in r.floats(q+0x5c+0xa0,3))+(round(r.f32(q+0x5c+0xb0),1),)
                if v[0]>3: continue
                if pp.get(q)!=v: X['pf'].append((f.number,q)+v); pp[q]=v
                if nd not in names and 0x80000000<=nd<0x94000000:
                    names[nd]=(r.u32(nd),r.u32(nd+4),r.u32(nd+8))+tuple(round(x) for x in r.floats(nd+0x44,3))
            except Exception: pass
        for a,m,o in mods:
            try:
                q=r.u32(a+o)
                c=r.u32(q+0x2c) if 0x80000000<=q<0x94000000 and r.u32(q) in CH else 0
                if c:
                    fr=r.f32(q+0x18); old=prev.get(a)
                    if old is None or old[0]!=c or fr<old[1]-0.5:
                        nm=r.text(c+r.s32(c+0x18)) if r.bytes(c,4)==b'CHR0' else '?'
                        X['anim'].append((f.number,m,a,nm,round(fr,1),round(r.f32(q+0x1c),2),tuple(round(r.f32(a+0x3c+k)) for k in (12,28,44))))
                    prev[a]=(c,fr)
                elif prev.get(a,(0,0))[0]: X['anim'].append((f.number,m,a,'-',0,0,())); prev[a]=(0,0)
            except Exception: pass
    X['nodes']=names
    pickle.dump(X,open(O+'%05d.tmp'%s,'wb')); os.rename(O+'%05d.tmp'%s,O+'%05d.pkl'%s); os.remove(p)
    return n
while True:
    did=False
    for s in sorted(sizes):
        if s%of!=me or os.path.exists(O+'%05d.pkl'%s): continue
        p=D+'seg_%05d.wft'%s
        if os.path.exists(p) and os.path.getsize(p)>sizes[s] and time.time()-os.path.getmtime(p)>1.5:
            t=time.time()
            try: n=one(s); print(s,n,'%.1fs'%(time.time()-t),flush=True)
            except Exception as e: print('ERR',s,repr(e),flush=True); os.path.exists(p) and os.rename(p,p+'.bad')
            did=True
    if not did:
        if os.path.exists('/home/claude/work/cov/stop'): break
        time.sleep(2)
