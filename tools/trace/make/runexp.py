from filmlib import *; from turns import spot; import collections
E,G,side=pickle.load(open('runs.pkl','rb')); Wn=pickle.load(open('wn.pkl','rb'))
# two of the volcano's points lie under island spaces 74 and 78 on the map: keep them apart
VOL={'~398,-917','~829,-559','~263,965','~-542,840'}
def fx(a,b): return ('~v'+a if a in('74','78') and b in VOL else a, '~v'+b if b in('74','78') and a in VOL else b)
E={fx(*k):v for k,v in E.items() if k!=('~-542,840','29')}
G2={}
for n,L in G.items():
    for r,g,a in L: G2.setdefault('~v'+n if n in('74','78') and a in VOL else n,[]).append((r,g,a))
G=G2
import moves; pos={str(i):(x,y,z) for i,_,x,y,z in moves.SP['island']}
def mode(L): return collections.Counter(L).most_common(1)[0]
W={}
for n,L in G.items():
    far=[g for r,g,a in L if r>60] or [g for r,g,a in L]
    y=mode([g[0] for r,g,a in L]); d=mode([g[2] for r,g,a in L]); 
    pt=mode([g[1] for g in far]) if far else (min(g[1] for r,g,a in L),0)
    W[n]=(y[0],pt[0],d[0],y[1],pt[1],d[1],len(L))
R={}
for (st,p),c in Wn.items():
    m,cnt=c.most_common(1)[0]; s=spot(p)
    if m[1]==35.0 and m[2]==500.0: R[s]=m[0]
    elif st==18 and m[3:]==(0,150,0): W.setdefault(s,(m[0],m[1],m[2],cnt,cnt,cnt,cnt)); 
print('W',len(W),' '.join('%s:%g/%g/%g(%d)'%(n,*w[:3],min(w[3:6])) for n,w in sorted(W.items(),key=lambda x:x[0].zfill(12))))
print('R',len(R),R)
bad=[]
out={'edges':{},'walk':{n:list(w[:3]) for n,w in W.items()},'roll':R}
for (a,b),L in E.items():
    if a==b: continue
    e=min(L,key=lambda e:(e['first'],abs(len(e['pts'])-np.median([len(x['pts']) for x in L]))))
    P=np.array([q[0] for q in e['pts']]); Y=np.unwrap(np.radians([q[1] for q in e['pts']])); n=len(P)-1
    ks=sorted(set(rdp(P[:,0],.6)+rdp(P[:,1],.6)+rdp(P[:,2],.6)+rdp(np.degrees(Y),1.0)))
    out['edges']['%s>%s'%(a,b)]=[n,ks,[[round(float(P[i,j]),1) for i in ks] for j in range(3)],[round(math.degrees(Y[i]),1) for i in ks]]
    sp=np.linalg.norm(np.diff(P,axis=0),axis=1); 
    if not e['first'] and abs(np.median(sp)-27.5)>1.5: bad.append((a,b,round(float(np.median(sp)),1),n))
print('speed off',bad)
json.dump(out,open('/home/claude/v18/party-island/assets/board-game-island/runs.json','w'),separators=(',',':'))
print(os.path.getsize('/home/claude/v18/party-island/assets/board-game-island/runs.json'))
for k,c in sorted(side.items(),key=lambda x:str(x[0]))[:40]: 
    if sum(c.values())>200: print(k,[(tuple(int(v) for v in q),n) for q,n in c.most_common(3)],end='; ')
