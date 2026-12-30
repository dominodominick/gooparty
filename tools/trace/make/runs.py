from filmlib import *; from camrun import ypd; from turns import spot
import collections
E={};G=collections.defaultdict(list);side=collections.defaultdict(collections.Counter);SP=[]
for k in (1,2):
    st={};last=None;pg={};N={};lastn=None
    for s in SEG[k-1]:
        if not os.path.exists(SC+'%d/%05d.z'%(k,s[0])): st={};pg={}; continue
        o=load(k,s[0]); N.update(o['nodes'])
        for f in o['frames']:
            key=(tuple(sorted((p,v[12]) for p,v in f[3].items())),f[2].get(0) and tuple(f[2][0]))
            if key==last: continue
            last=key
            if lastn and f[0]>lastn+8: st={};pg={}
            lastn=f[0]
            c=f[2].get(0)
            for p,v in f[3].items():
                if p>3: continue
                if v[7]!=9:
                    if v[7]==0 and v[8] in N and v[15]:
                        q=N[v[8]]; d=np.array(v[:3])-np.array(q[3:6]); side[(spot(q[3:6]),v[11])][tuple(np.round(d).astype(int))]+=1
                    st.pop(p,None); continue
                a=v[8]; e=st.get(p); M=np.array(v[15]).reshape(3,4) if v[15] else None
                yaw=round(math.degrees(math.atan2(M[0,2],M[2,2])),1) if M is not None else 0
                y=np.array(ypd(c)) if c else None; g=None
                if y is not None and p in pg:
                    d=y-pg[p]; d[0]=(d[0]+180)%360-180; g=pg[p]+d/.6
                if y is not None: pg[p]=y
                if e is None: st[p]=e=dict(a=a,run=0,pts=[],k=k,f0=f[0],first=True)
                if a!=e['a']:
                    na,nb=N.get(e['a']),N.get(a)
                    if na and nb:
                        ed=(spot(na[3:6]),spot(nb[3:6])); E.setdefault(ed,[]).append(dict(first=e['first'],pts=e['pts']+[(tuple(v[:3]),yaw,None if g is None else tuple(g))],k=k,f=f[0],run=e['run']))
                        if g is not None: G[spot(nb[3:6])].append((e['run'],tuple(np.round(g,1)),ed[0]))
                    st[p]=e=dict(a=a,run=e['run'],pts=[],first=False)
                e['pts'].append((tuple(v[:3]),yaw,None if g is None else tuple(g))); e['run']+=1
pickle.dump((E,dict(G),dict(side)),open('runs.pkl','wb'))
print(len(E)); 
fwd=[e for e in E if len(E[e])]
print(' '.join('%s>%s:%d'%(a,b,len(E[(a,b)])) for a,b in E)[:3000])
