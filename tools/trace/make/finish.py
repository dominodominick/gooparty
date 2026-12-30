# films0.json -> films.json (each camera shot tied to the player it follows) and js15/board/filmIndex.js (what the host needs)
import json,math,numpy as np,sys
P='/home/claude/v18/party-island/'
F=json.load(open('films0.json')); R=json.load(open(P+'assets/board-game-island/runs.json'))
def val(t,i):
    if not isinstance(t,list): return np.full(len(i),float(t))
    return np.interp(i,t[0],t[1])
IDX={}
for name,f in F.items():
    n=f['n']; fr=np.arange(n); cam=np.array([val(t,fr) for t in f['cam'][:6]]).T
    pos={r:np.array([val(t,fr) for t in w['at'][:3]]).T for r,w in f['who'].items()}
    keep={r:p for r,p in pos.items() if r=='me' or (math.dist(p[0],p[-1])>250 and max(np.abs(p[0]).max(),1)>50)}
    # other players: numbered again, the ones that really go somewhere
    who={'me':f['who']['me']}; pp={'me':pos['me']}
    for r in keep:
        if r!='me': k='o%d'%(len(who)-1); who[k]=f['who'][r]; pp[k]=pos[r]
    f['who']=who
    cuts=[0]+[i for i in range(1,n) if math.dist(cam[i][:3],cam[i-1][:3])>450]+[n]
    cuts=[c for i,c in enumerate(cuts) if i==0 or c-cuts[i-1]>=2 or c==n]
    shots=[]
    for a,b in zip(cuts,cuts[1:]):
        if b<=a: continue
        tg=cam[a:b,3:6]; best=None
        for r,p in pp.items():
            A,B=p[0],p[-1]; near=lambda q,X:min(math.dist(x,X) for x in q)
            hd=max(1,len(tg)//6)
            sA,sB,eA,eB=near(tg[:hd],A),near(tg[:hd],B),near(tg[-hd:],A),near(tg[-hd:],B)
            if math.dist(A,B)>250 and sA<700 and eB<700: c=(min(sA,eB)-50,[r,0,1])
            elif math.dist(A,B)>250 and sB<700 and eA<700: c=(min(sB,eA)-50,[r,1,0])
            else:
                dA,dB=np.median([math.dist(x,A) for x in tg]),np.median([math.dist(x,B) for x in tg]); c=(min(dA,dB),[r,0 if dA<=dB else 1])
            if best is None or c[0]<best[0]: best=c
        shots.append([a]+(best[1] if best[0]<1500 else []))
    f['shots']=shots; f['pts']={r:[[round(float(v),1) for v in p[0]],[round(float(v),1) for v in p[-1]]] for r,p in pp.items()}
    d=[x for x in f.get('dice',[]) if x[2] is not None]; e={'n':n}
    if d: e['dice']=[min(x[1] for x in d),min(x[2] for x in d),max(x[3] for x in d)]
    if len(who)>1: e['cast']=len(who)-1
    if name.split('.')[0] in('crates','barrels'): e['pick']=next(r[0] for r in who['me']['clips'] if r[1]=='pm000_04')
    IDX[name]=e
for n,m in {'volcano.dodge':[584,648,'yes'],'volcano.fall':[390,452,'no'],'spike.pass':[331,406,'yes'],'spike.chase':[348,418,'no'],'dragon.smash':[459,525,'yes'],'dragon.fire':[417,489,'no']}.items(): F[n]['mark']=m   # (read off the recorded pictures)
json.dump(F,open(P+'assets/board-game-island/films.json','w'),separators=(',',':'))
EG={k:v[0] for k,v in R['edges'].items()}
open(P+'js15/board/filmIndex.js','w').write('// Generated from the recordings (tools/trace): how long each moment is, in the game\'s frames (60 a second). Do not edit.\n// dice: [they appear, Stop pressed, the last one is still]\nexport const FILMS = %s;\n// frames to run each piece of the path\nexport const EDGES = %s;\n'%(json.dumps(IDX,separators=(',',':')),json.dumps(EG,separators=(',',':'))))
for n in ('spring.12','tornado.21.4','tornado.36.5','ufo.16','ufo.57','skull.29','inside.1','lava.35','spike.chase','dino.good.33','volcano.fall','crates.break2','dragon.smash','final.win','eruption.35','inside.exit','duel.pick'): print(n,IDX[n],F[n]['shots'],F[n]['pts'])
