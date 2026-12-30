import sys; sys.path.insert(0,'/home/claude/work')
from filmlib import *; import json
from dice import dice
OUT={'one':[],'two':[]}
for a,b,kind,press in [(348201,348472,'one',44),(358293,358558,'one',45),(372753,372999,'one',44),(342992,343312,'two',32),(344307,344629,'two',44),(355503,355812,'two',44),(371036,371351,'two',44)]:
    F,D=dice(1,a,b); D={q:{i:m[2] for i,m in d.items()} for q,d in D.items()}; T=[]
    for q,d in sorted(D.items(),key=lambda x:x[1][sorted(x[1])[len(x[1])//2]][3]):
        y=[d[i][7] if i in d else 250 for i in range(press-1,len(F))]
        if max(y)<300: continue
        ks=[i for i in range(press-1,len(F)) if i in d]; Ms=[d[i] for i in ks]; v=[abs(d[i][7]-250)>.4 for i in ks]; end=max(i for i,x in enumerate(v) if x)+2
        # still turning a little after the last bounce: until the turn stops
        R=[np.array(M).reshape(3,4)[:,:3] for M in Ms]; e2=max([i for i in range(1,len(R)) if np.abs(R[i]-R[i-1]).max()>.002] or [end])+1; end=max(end,e2)
        Ms=Ms[:end+1]; t=trs(Ms); T.append(dict(n=end,x=t[0],y=t[1],q=t[3:7]))
    print(kind,[x['n'] for x in T],len(F)-press); OUT[kind].append(T)
json.dump(OUT,open('/home/claude/v18/party-island/assets/board-game-island/throws.json','w'),separators=(',',':'))
print(os.path.getsize('/home/claude/v18/party-island/assets/board-game-island/throws.json'))
