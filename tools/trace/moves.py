# every player's space over time, joined over all files -> rests, moves, map animations
import pickle,glob,json,re,sys
SP=json.load(open('/home/claude/v18/party-island/tools/trace_spaces.json'))
I=[(s[2],s[4],'%d'%s[0],s[1],s[3]) for s in SP['island']]
V=[(s[2]-43750,s[4],'V%d'%s[0],s[1],s[3]) for s in SP.get('volcano',[])]
def space(x,y,z):
    best=min(I+V,key=lambda s:(s[0]-x)**2+(s[1]-z)**2+(s[4]-y)**2); d=((best[0]-x)**2+(best[1]-z)**2+(best[4]-y)**2)**.5
    return best[2] if d<60 else '~%d/%d'%(x,z)
def load():
    T=[];M=[];F={}
    for p in sorted(glob.glob('/home/claude/work/cov/x/*.pkl')):
        X=pickle.load(open(p,'rb')); n={k:space(*v[3:]) for k,v in X['nodes'].items()}; ty={k:v[1:3] for k,v in X['nodes'].items()}
        F.update(X['frames'])
        for r in X['pf']: T.append((r[0],r[2],n.get(r[3],'?'),r[4],r[5],r[6],r[7],r[8:11],r[11],X['seg']))
        for a in X['anim']: M.append(a+(X['seg'],))
    return T,M,F
if __name__=='__main__':
    print(list(SP.keys())); print(SP['volcano'] if 'volcano' in SP else [ (k,str(v)[:300]) for k,v in SP.items() if k!='island'])
    print([(s[0],s[1]) for s in SP['island'] if s[1]!='blank'])
    T,M,F=load(); import collections
    print(len(T),len(M)); print(collections.Counter(t[2] for t in T if t[2].startswith('(')).most_common(20))
    print(collections.Counter((m[1],m[3]) for m in M if re.match(r'm001_|op|mr001|s0',m[1]) and m[3] not in('-','m001_21','m001_40_1','m001_35_1')).most_common(90))
