from filmlib import *; import json
P='/home/claude/v18/party-island/'
S0=[s for s in json.load(open('statics0.json')) if s[0]=='m001_22']; out={}
def quatv(M): return quat(M)
def grab(k,segs,p,a,b,extra):
    F=[]
    for s in segs: F+=load(k,s)['frames']
    D=[];last=None
    for f in F:
        v=f[3].get(p)
        if not v: continue
        key=(tuple(v[:3]),v[12])
        if key==last: continue
        last=key; D.append(f)
    A=min(range(len(D)),key=lambda i:math.dist((D[i][3][p][0],D[i][3][p][2]),a)); B=min(range(A,min(len(D),A+400)),key=lambda i:math.dist((D[i][3][p][0],D[i][3][p][2]),b))
    print(k,segs,p,'n',B-A,[round(x) for x in D[A][3][p][:3]],[round(x) for x in D[B][3][p][:3]],len(D))
    rows=[]
    for f in D[A:B+extra]:
        r={}
        for m in f[4]:
            if m[0]=='m001_22':
                M=np.array(m[2]).reshape(3,4); c=M[:,3]; i=min(range(10),key=lambda j:math.dist((S0[order[j]][1][0],S0[order[j]][1][2]),(c[0],c[2]))) ; r[i]=(c,M[:,:3]) 
        rows.append(r)
    return rows,B-A
# static order: sorted by z, unique boards
z=sorted(range(len(S0)),key=lambda i:-S0[i][1][2]); order=[]
for i in z:
    if not order or abs(S0[order[-1]][1][2]-S0[i][1][2])>20: order.append(i)
print(len(S0),len(order),[S0[i][1][:3] for i in order])
for name,(k,segs,p,a,b) in {'go':(1,(259,),0,(-4638,-164),(-4366,-1681)),'back':(1,(22,),3,(-4366,-1681),(-4638,-164))}.items():
    rows,n=grab(k,segs,p,a,b,75)
    print(name,len(rows),n,[len(r) for r in rows][::20]); 
    out[name]=dict(n=n,rows=rows)
import pickle; pickle.dump((out,[S0[i] for i in order]),open('bridge.pkl','wb'))
for name in out:
    r=out[name]['rows']; print(name,[ [round(float(q[4][0][1]),1) if 4 in q else None] for q in r[::12]])
R=json.load(open(P+'assets/board-game-island/runs.json')); B={}
for name in out:
    rows=out[name]['rows']; T=[]
    for i in range(10):
        ks=[j for j,r in enumerate(rows) if i in r]; c=np.array([rows[j][i][0] for j in ks]); q=[]
        for j in ks:
            m=np.eye(4)[:3].copy(); m[:,:3]=rows[j][i][1]; v,_=quat(m); q.append(v if not q or np.dot(v,q[-1])>0 else -v)
        q=np.array(q); full=np.arange(len(rows)); C=np.array([np.interp(full,ks,c[:,a]) for a in range(3)]).T; Q=np.array([np.interp(full,ks,q[:,a]) for a in range(4)]).T
        T.append([tr(C[:,a],.4,1) for a in range(3)]+[tr(Q[:,a],.002,4) for a in range(4)])
    B[name]=[out[name]['n'],len(rows),T]
R['bridge']=B; json.dump(R,open(P+'assets/board-game-island/runs.json','w'),separators=(',',':')); import os; print(os.path.getsize(P+'assets/board-game-island/runs.json')//1024,'KB')
