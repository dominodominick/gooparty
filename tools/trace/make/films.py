from filmlib import *; from look2 import fr2
import json
EV=json.load(open('ev.json')); O={}; INFO=[]
def cast(F,me):
    r=[]
    for p in range(4):
        if p==me: continue
        L=[f[3][p] for f in F if p in f[3]]
        if not L: continue
        P=np.array([v[:3] for v in L]); mv=np.ptp(P,axis=0).max(); st={v[7] for v in L}
        if mv>150 : r.append(p)
    return r
def marks(F):
    """the dice: [[model, first frame, press frame, still again, gone]]"""
    D={}
    for i,f in enumerate(F):
        for m in f[4]:
            if m[0].startswith('op001_dice') and m[6]==1: D.setdefault((m[0],m[1]),{})[i]=m[2]
    out=[]
    for q,d in D.items():
        ks=sorted(d); 
        runs=[[ks[0]]]
        for a,b in zip(ks,ks[1:]):
            if b-a>25: runs.append([b])
            else: runs[-1].append(b)
        for r in runs:
            y=[d[i][7] for i in r]; mv=[i for i,v in zip(r,y) if abs(v-y[0])>.5]
            out.append([q[0],r[0],mv[0] if mv else None,mv[-1] if mv else None,r[-1]])
    return sorted(out,key=lambda x:x[1])
LOOSE={'m001_20','m001_22','m001_30','m001_31','m001_36','m001_43','m001_51','m001_52','m001_61','m001_62','m001_70','m001_72','m001_77','op001_tornado','m001_25','m001_50','m001_35l','m001_60','m001_40'}
def keep(name,p):
    m=p['m']; cl=[c[1] for c in p.get('clips',[]) if c[1]]
    if m=='m001_25': return name.startswith('vine')
    if m in('m001_30','m001_31') and not name.startswith('statue'): return False
    if m=='m001_50' and not name.startswith('spike'): return False
    if m=='m001_35' and not name.startswith('dragon'): return False
    if m=='m001_50': return True
    if m in LOOSE and not cl: return False
    return True
from px import px
PX={}
def boxes(k,F):
    """when a dialogue box is open: its cream paper along the bottom of the screen"""
    ix={f[0]:i for i,f in enumerate(F)}; on=[]
    for s in SEG[k-1]:
        if s[4]>=F[0][0] and s[3]<=F[-1][0]:
            if (k,s[0]) not in PX: 
                try: PX[(k,s[0])]=[(f,im[150:172,58:262]) for f,t,im in px(k,s[0])]
                except Exception: PX[(k,s[0])]=[]
            for f,im in PX[(k,s[0])]:
                if F[0][0]<=f<=F[-1][0]:
                    m=im.reshape(-1,3).astype(int); c=((m[:,0]>215)&(m[:,1]>195)&(m[:,2]>165)&(m[:,0]-m[:,2]<75)).mean()
                    i=ix.get(f) or min(ix.values(),key=lambda j:abs(F[j][0]-f)); on.append((i,c>.5))
    r=[]
    for i,o in on:
        if o: 
            if r and r[-1][2]: r[-1][1]=i
            else: r.append([i,i,True])
        elif r: r[-1][2]=False
    return [[max(0,a-6),b+6] for a,b,_ in r]
def add(name,k,f0,f1,me,i0=0,i1=None,roles=None):
    F=frames_of(k,f0,f1)[i0:i1]
    if len(F)<5: INFO.append((name,'EMPTY')); return
    r=cast(F,me) if roles is None else roles
    o=film(k,F[0][0],F[-1][0],me,r,F=F); o['props']=[p for p in o['props'] if not (p.get('c') and not p['m'].startswith('op001_jump')) and p['m']!='mr001_03' and not (p['m'] in(('m001_40',) if name.startswith('spike') else ('m001_40','m001_50')) and all(c[1] in(None,'m001_40_1','m001_50_1') for c in p.get('clips',[])))]
    d=marks(F); 
    if d: o['dice']=d
    o['props']=[p for p in o['props'] if keep(name,p)]
    b=boxes(k,F)
    if b: o['box']=b
    O[name]=o; INFO.append((name,o['n'],r,len(json.dumps(o))//1024,[p['m'][5:]+(':'+str(p['clips'][0][1])[-2:] if p.get('clips') else '') for p in o['props']],[x[2:4] for x in d if x[2]],o.get('box')))
def ev(name,k,t,me=None,pre=0,post=0,**kw):
    c=min((c for c in EV if c['k']==k and 'f1' in c and (me is None or c['p']=='P%d'%me)),key=lambda c:abs(c['t0']-t))
    if abs(c['t0']-t)>1: INFO.append((name,'no event near',t)); return
    add(name,k,c['f0']-pre,c['f1']+post,int(c['p'][1]),**kw)
def tm(name,k,t0,t1,me,at=None,leave=None,end=None,**kw):
    # at: starts when they reach that star; leave: ends when they first run (pm405_04) or walk off after `leave` frames; end: at turn end
    f0,f1=fr2(k,t0),fr2(k,t1); F=frames_of(k,f0,f1); a=0;b=len(F)
    if at: a=next(i for i,f in enumerate(F) if me in f[3] and math.dist((f[3][me][0],f[3][me][2]),at)<4)
    if leave is not None: b=next(i for i in range(a+leave,len(F)) if math.dist(F[i][3][me][:3],F[i-1][3][me][:3])>3)
    if end: b=next(i for i in range(a+20,len(F)) if F[i][3][me][7] in(15,0))
    kw.setdefault('i0',a); kw.setdefault('i1',b); add(name,k,f0,f1,me,**kw)
for a,b,k,t in [(12,16,1,363.36),(17,21,1,444.31),(56,60,1,4042.73),(66,70,1,4884.08),(1,6,1,5738.84),(34,39,1,6203),(44,50,1,1069.09),(54,59,1,3926.17),(10,16,1,266.08),(38,45,2,1235.6),(51,57,2,944.6),(62,68,1,4725.81)]: ev('spring.%d'%a,k,t)
for a,k,t in [(22,1,581.88),(69,1,5162.41),(77,1,5336.02)]: ev('spring.%d'%a,k,t)
ev('lava.27',1,1642.6); ev('lava.35',1,1749.7); ev('lava.44',2,1092.53)
for a,k,t in [(28,1,900.21),(30,1,1040.19),(45,1,3259.95)]: ev('statue.%d'%a,k,t)
ev('dino.good.33',1,1516.77); ev('dino.bad.33',1,1085.75); ev('dino.good.46',1,3321.29); ev('dino.bad.46',1,3291.11)
for a,k,t in [('21.4',1,463.85),('21.5',1,528.86),('21.6',1,551.95),('21.0',1,1392.89),('36.5',1,1770.59),('68.5',1,4909.06),('72.5',1,5206.12)]: ev('tornado.'+a,k,t)
for a,k,t in [(16,1,416.16),('16b',1,5765.35),('16c',1,5951.58),(40,2,1264.84),(57,1,4059.12),(76,1,5307.66)]: ev('ufo.%s'%a,k,t)
ev('skull.29',1,928.54); ev('skull.71',1,5181.61); ev('eruption.35',1,1598.09)
ev('inside.1',1,1107.44); ev('inside.3',1,1626.2); ev('inside.shout',1,2059.58); tm('inside.exit',1,1816.97,1821.95,3)
for n,k,t in [(1,1,131.07),(2,1,225.29),(3,2,135.08),(4,1,388.69),(5,1,239.47),(6,1,5757.61)]: ev('vine.%d'%n,k,t) if n!=3 else ev('vine.3',2,128)
tm('dragon.smash',1,5793.6,5813.2,3,i0=28,i1=1038); tm('dragon.fire',1,150,176,0,at=(-2342,-3434),end=1)
ev('crates.made',1,6060.7); ev('crates.break1',1,2704.25); ev('crates.break2',1,2005.01); ev('crates.break3',1,2433.74)
ev('barrels.made',1,1982.12); ev('barrels.break1',1,2500.78); ev('barrels.break2',1,1961.22); ev('barrels.break3',1,2897.1)
tm('volcano.dodge',1,6066,6085,0,at=(1071,1407),leave=450); tm('volcano.fall',1,3486,3512,3,at=(1071,1407),end=1)
tm('spike.pass',1,6333,6349,0,at=(-1961,392),leave=200); tm('spike.chase',1,4084,4117,3,at=(-1961,392),end=1)
tm('spike.shatter',1,4733.9,4737.2,2,roles=[]); tm('round',1,5821.7,5828,2,roles=[],i0=0,i1=279)
tm('duel.pick',1,1793.9,1800,1); tm('duel.back',1,1805.2,1812.0,1); tm('rest.lose',1,766.6,772.5,3,i0=6); tm('rest.win',1,879.6,891.3,0,i0=6,i1=532,roles=[]); tm('return',1,5899.6,5902,0,roles=[]); tm('return.first',1,5721.8,5728.1,0,roles=[])
ev('final.miss',1,5361.73); ev('final.win',1,6349.93)
if __name__=='__main__':
    for x in INFO: print(*x)
    s=json.dumps(O,separators=(',',':')); print(len(O),len(s)//1024,'KB'); open('films0.json','w').write(s)
