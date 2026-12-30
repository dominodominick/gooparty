import moves,json,collections
T,M,F=moves.load(); S={str(s[0]):(s[2],s[4]) for s in moves.SP['island']}
by=collections.defaultdict(list)
for t in T: by[t[1]].append(t)
print('crossings')
for p,L in by.items():
    i=0
    while i<len(L):
        if L[i][2]=='42' and L[i][3]==11 and L[i][7][2]>-1650 or (L[i][3]==11 and -1500<L[i][7][2]<-1300 and 2400<L[i][7][0]<3100):
            j=i
            while j+1<len(L) and L[j+1][3]==11 and L[j+1][0]-L[j][0]<400: j+=1
            seg=[t for t in L[i:j+1]]
            mid=[t[7] for t in seg if -1300<t[7][2]<-300]
            br=[m for m in M if m[3] in('m001_27','m001_29') and seg[0][0]<=m[0]<=seg[-1][0]]
            if mid: 
                x=sum(q[0] for q in mid)/len(mid)
                if seg[-1][0]-seg[0][0]>60: print(seg[0][0],round(F[seg[0][0]]),'P%d'%p,'crates' if x>2750 else 'barrels','BREAK %s z%d'%(br[0][3],br[0][6][2]) if br else 'made it','avg x',round(x),'min y',round(min(q[1] for q in mid)))
            i=j+1
        else: i+=1
for nm in ('49','61','24','7','78'):
    print(nm,S[nm]); 
    for p,L in by.items():
        prev=None;start=None
        for a,b in zip(L,L[1:]):
            if (a[7][0]-S[nm][0])**2+(a[7][2]-S[nm][1])**2<120**2 and b[0]-a[0]>=60 and a[3] in(9,11,10):
                print('   P%d f%d t%d still %d frames, node %s st %d steps %d, then node %s'%(p,a[0],F[a[0]],b[0]-a[0],a[2],a[3],a[4],b[2]))
