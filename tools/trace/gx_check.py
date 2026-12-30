"""Reads the graphics commands of one trace file and counts its draws: gx_check.py 265 18700 (where the vertex settings and the leftovers sit in a registers record)."""
import sys,struct,collections; sys.path.insert(0,'/home/claude/v18/party-island/tools/trace'); import wft
D='/mnt/user-data/uploads/trace/2026-12-29_21-19-45/'
CS=[2,2,3,4][:0]
def vsize(lo,hi,vat,f):
    a,b,c=vat[0][f],vat[1][f],vat[2][f]; n=0
    n+=lo&1; n+=bin(lo>>1&0xFF).count('1')
    fs=[1,1,2,2,4,0,0,0]
    def comp(mode,d): return {0:0,1:d,2:1,3:2}[mode]
    n+=comp(lo>>9&3,(3 if a&1 else 2)*fs[a>>1&7])
    nm=lo>>11&3; nbt=a>>9&1; i3=a>>31
    if nm==1: n+=(9 if nbt else 3)*fs[a>>10&7]
    elif nm: n+=(nm-1)*(3 if nbt and i3 else 1)
    cs=[2,3,4,2,3,4,0,0]
    n+=comp(lo>>13&3,cs[a>>14&7]); n+=comp(lo>>15&3,cs[a>>18&7])
    T=[(a>>21&1,a>>22&7),(b&1,b>>1&7),(b>>9&1,b>>10&7),(b>>18&1,b>>19&7),(b>>27&1,b>>28&7),(c>>5&1,c>>6&7),(c>>14&1,c>>15&7),(c>>23&1,c>>24&7)]
    for i,(e,t) in enumerate(T): n+=comp(hi>>(2*i)&3,(2 if e else 1)*fs[t])
    return n
st=None; buf=b''; stats=collections.Counter(); per=[]
it=wft.frames(D+'seg_00014.wft'); fr=0
regs={r.frame:r.data() for r in wft.records(D+'seg_00014.wft') if r.kind==7}
def run(buf,ram,dl=False):
    i=0;n=len(buf); draws=0
    while i<n:
        o=buf[i]
        if o in(0,0x48): i+=1; continue
        need=6 if o==8 else 5 if o==0x61 or 0x20<=o<0x40 and o&7==0 else 9 if o==0x40 else 5 if o==0x10 else 3 if o>=0x80 else None
        if need is None: stats['bad']+=1; return i+1,draws,True
        if i+need>n: break
        if o==8:
            r=buf[i+1]; v=struct.unpack_from('>I',buf,i+2)[0]
            if r==0x50: st['lo']=v
            elif r==0x60: st['hi']=v
            elif 0x70<=r<0xA0: st['vat'][(r>>4)-7][r&7]=v
        elif o==0x10:
            need+=4*((struct.unpack_from('>H',buf,i+1)[0]&15)+1)
            if i+need>n: break
        elif o>=0x80:
            need+=struct.unpack_from('>H',buf,i+1)[0]*vsize(st['lo'],st['hi'],st['vat'],o&7)
            if i+need>n: break
            draws+=1
        elif o==0x40:
            a,s=struct.unpack_from('>II',buf,i+1); u,d,bad=run(ram.bytes(a,s),ram,True); draws+=d; stats['lists']+=1
            if u!=s: stats['list leftovers']+=1
        i+=need
    return i,draws,False
for f in it:
    if st is None:
        if f.number in regs:
            d=regs[f.number]; x=struct.unpack('<%dI'%(len(d)//4),d[:len(d)//4*4])
            K=int(sys.argv[1]); print('reg size',len(d)); lo,hi=x[K],x[K+1]; st={'lo':lo,'hi':hi,'vat':[list(x[K+2+8*j:K+10+8*j]) for j in range(3)]}
            tail=int(sys.argv[2]); buf=d[tail:]; print(hex(lo),hex(hi),'carry',len(buf))
        continue
    buf+=f.commands; u,d,bad=run(buf,f.ram); buf=buf[u:]; per.append(d)
    if bad: print('bad at',f.number); break
print(stats,len(per),'frames; draws avg',sum(per)/len(per),'max',max(per),'left',len(buf))
