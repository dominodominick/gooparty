import sys,math; sys.path.insert(0,'/home/claude/work'); sys.path.insert(0,'/home/claude/v18/party-island/tools/trace')
from lib import *; import scene
AMB={'m001_21','m001_08','m001_09','m001_10','m001_11','m001_78','m001_12','m001_41','m001_42','m001_05'}
def frames_of(k,f0,f1):
    """logic frames f0..f1 (repeats dropped)"""
    F=[]
    for s in SEG[k-1]:
        if s[4]>=f0 and s[3]<=f1 and not os.path.exists(SC+'%d/%05d.z'%(k,s[0])): print('missing',k,s[0]); continue
        if s[4]>=f0 and s[3]<=f1: F+=[f for f in load(k,s[0])['frames'] if f0<=f[0]<=f1]
    out=[];last=None
    for f in F:
        key=(tuple(sorted((p,v[12]) for p,v in f[3].items())),f[2].get(0) and tuple(f[2][0]),tuple(v[:3] for _,v in sorted(f[3].items())))
        if key==last and any(c[1] for p,v in f[3].items() for c in v[12]): continue
        last=key; out.append(f)
    return out
def rdp(v,tol):
    v=np.asarray(v,float); n=len(v); keep=[0,n-1] if n>1 else [0]; st=[(0,n-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        x=np.arange(a+1,b); d=np.abs(v[a]+(v[b]-v[a])*(x-a)/(b-a)-v[a+1:b]); i=int(d.argmax())
        if d[i]>tol: k=a+1+i; keep.append(k); st+=[(a,k),(k,b)]
    keep=sorted(set(keep)); return keep
def tr(v,tol,dec):
    v=np.asarray(v,float)
    if np.ptp(v)<=tol: return round(float(v[0]),dec)
    k=rdp(v,tol); return [k,[round(float(v[i]),dec) for i in k]]
def quat(M):
    m=np.array(M).reshape(3,4)[:,:3]; s=np.linalg.norm(m,axis=0); 
    R=m/np.where(s>1e-6,s,1)
    if np.linalg.det(R)<0: s=s*[-1,1,1]; R=R*[-1,1,1]
    t=R[0,0]+R[1,1]+R[2,2]
    if t>0: q=math.sqrt(t+1)*2; w=q/4; x=(R[2,1]-R[1,2])/q; y=(R[0,2]-R[2,0])/q; z=(R[1,0]-R[0,1])/q
    elif R[0,0]>R[1,1] and R[0,0]>R[2,2]: q=math.sqrt(1+R[0,0]-R[1,1]-R[2,2])*2; w=(R[2,1]-R[1,2])/q; x=q/4; y=(R[0,1]+R[1,0])/q; z=(R[0,2]+R[2,0])/q
    elif R[1,1]>R[2,2]: q=math.sqrt(1+R[1,1]-R[0,0]-R[2,2])*2; w=(R[0,2]-R[2,0])/q; x=(R[0,1]+R[1,0])/q; y=q/4; z=(R[1,2]+R[2,1])/q
    else: q=math.sqrt(1+R[2,2]-R[0,0]-R[1,1])*2; w=(R[1,0]-R[0,1])/q; x=(R[0,2]+R[2,0])/q; y=(R[1,2]+R[2,1])/q; z=q/4
    return np.array([x,y,z,w]),s
def trs(Ms):
    P=np.array([np.array(M).reshape(3,4)[:,3] for M in Ms]); Q=[];S=[];last=None
    for M in Ms:
        q,s=quat(M)
        if last is not None and q@last<0: q=-q
        Q.append(q);S.append(s);last=q
    Q=np.array(Q);S=np.array(S)
    return [tr(P[:,i],.25,1) for i in range(3)]+[tr(Q[:,i],.0015,4) for i in range(4)]+([tr(S.mean(1),.003,3)] if np.ptp(S,axis=1).max()<.01 else [tr(S[:,i],.003,3) for i in range(3)])
def ranges(on,gap=5):
    """[[from,to)...] of True, small holes filled (a frame caught half way)"""
    r=[];n=len(on);i=0
    while i<n:
        if on[i]:
            j=i
            while j<n and on[j]: j+=1
            if r and i-r[-1][1]<=gap: r[-1][1]=j
            else: r.append([i,j])
            i=j
        else: i+=1
    if r and r[0][0]<=gap: r[0][0]=0
    if r and n-r[-1][1]<=gap: r[-1][1]=n
    return [x for x in r if x[1]-x[0]>2]
def clipruns(L):
    """L: per frame the list of (clip,frame,weight). -> [[frame, clip, clip frame, rate, fade frames]]"""
    out=[];prev={};cur=None;curf=0;rate=1
    for i,cl in enumerate(L):
        d={c[0]:(c[1],c[2]) for c in cl}
        o={c:x for c,x in d.items() if c!='pm011_08'}; rest=1-sum(x[1] for x in o.values())
        if 'pm011_08' in d: d['pm011_08']=(d['pm011_08'][0],max(0,rest))
        # the one coming in: rising, or the only one
        full=[c for c,x in d.items() if x[1]>.999]
        ris=[c for c,x in d.items() if x[1]>1e-3 and (c not in prev or x[1]>prev[c][1]+1e-4) and x[1]<=.999]
        t=full[0] if full else (ris[0] if ris else cur)
        if t is None and d: t=max(d,key=lambda c:d[c][1])
        if t is None or t not in d: prev=d; continue
        fr=d[t][0]
        if t!=cur: out.append([i,t,round(fr,2),1,0]); cur=t; seen=0
        else:
            step=fr-curf
            if out and i-out[-1][0]==1 and 0<=step<8: out[-1][3]=round(step,3)
            elif abs(step-out[-1][3])>.05: out.append([i,t,round(fr,2),out[-1][3] if step<0 or step>8 else round(step,3),0])
        curf=fr
        if out and out[-1][4]==0 and d[t][1]>.999 and out[-1][1]==t: 
            st=[r for r in out if r[1]==t][-1]; 
            if not st[4]: st[4]=i-st[0]+1 if i>st[0] else 1
        prev=d
    return out
def film(k,f0,f1,me,roles=(),props=True,F=None):
    F=F or frames_of(k,f0,f1); n=len(F); o=dict(n=n,src=[k,F[0][0],F[-1][0],round(F[0][1],2)])
    cams=[f[2].get(0) for f in F]; last=next(c for c in cams if c); C=[]
    for c in cams: last=c or last; C.append(last)
    C=np.array(C); o['cam']=[tr(C[:,i],.25,1) for i in range(6)]+[tr(C[:,i],.001,4) for i in range(6,9)]
    o['fov']=round(float(C[0,9]),2)
    A={}
    Vs=[{q:scene.view(c) for q,c in f[2].items()} for f in F]
    def seen(M,V,VV): 
        W=np.eye(4);W[:3]=np.array(M).reshape(3,4); G=np.array(V).reshape(3,4)
        return any(np.abs((v@W)[:3]-G).max()<1 for q,v in VV.items() if q==0)
    for r,p in [('me',me)]+[('o%d'%i,q) for i,q in enumerate(roles)]:
        L=[f[3].get(p) for f in F]; lv=next(v for v in L if v); 
        for i,v in enumerate(L):
            if v is None or not v[15]: L[i]=lv
            else: lv=v
        A[r]=dict(at=trs([v[15] for v in L]),clips=clipruns([v[12] for v in L]),on=ranges([seen(v[15],v[16],V) for v,V in zip(L,Vs)]))
        fc=[v[13] for v in L]
        if any(fc): A[r]['face']=[[i,x] for i,x in enumerate(fc) if i==0 or x!=fc[i-1]]
    o['who']=A
    if props:
        P={}
        for i,f in enumerate(F):
            for m in f[4]:
                if m[0].startswith(('m001_0','np0','pl0','MDL0')) or m[0] in AMB or not m[0].startswith(('m001','mr001','op001','glow')): continue
                P.setdefault((m[0],m[1],m[6]),{})[i]=m
        X=[]
        for (nm,a,cam),d in P.items():
            on=ranges([i in d for i in range(n)]); 
            if not on: continue
            M=[];l=d[min(d)]
            for i in range(n): l=d.get(i,l); M.append(l)
            mv=max(np.ptp(np.array([m[2] for m in M]),axis=0))>.05; cl=[]
            for i,m in enumerate(M):
                if m[3] is None: 
                    if cl and cl[-1][1]: cl.append([i,None,0,0])
                    continue
                if not cl or cl[-1][1]!=m[3]: cl.append([i,m[3],m[4],1])
                else:
                    e=cl[-1]; want=e[2]+(i-e[0])*e[3]
                    if abs(m[4]-want)>1.01 and i in d:
                        if i-e[0]<=3 and 0<=m[4]-M[i-1][4]<6: e[2]=m[4]-(i-e[0])*(m[4]-M[i-1][4]); e[3]=round(m[4]-M[i-1][4],2)
                        else: cl.append([i,m[3],m[4],round(m[4]-M[i-1][4],2) if 0<m[4]-M[i-1][4]<6 else e[3]])
            whole=on==[[0,n]]
            if whole and not mv and not cl and nm!='m001_50': continue      # (stands there all along: part of the map)
            e=dict(m=nm,at=trs([m[2] for m in M]) if mv else trs(M[0][2:3]))
            if cam: e['c']=cam
            if not whole: e['on']=on
            if cl: e['clips']=[[c[0],c[1],round(c[2],2),c[3]] for c in cl]
            X.append(e)
        o['props']=X
    return o
if __name__=='__main__':
    o=film(1,344762,345196,1); s=json.dumps(o,separators=(',',':')); print(len(s),o['n'],o['who']['me']['clips'],o['who']['me']['on']); 
    for x in o['props']: print(x['m'],x.get('c'),x.get('on'),str(x.get('clips'))[:150],len(json.dumps(x['at'])))
