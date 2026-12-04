# Lists the frames where the camera or a Mii jumps (out/frames.json from tools/cam_jumps.mjs): (what, time, jump, neighbours, before, after).
import json,math,sys
F=json.load(open('out/frames.json'))
n=len(F[0])
def d(a,b,i): return math.dist(a[i:i+3],b[i:i+3])
out=[]
for k in range(2,len(F)-2):
  a,b=F[k-1],F[k]
  if b[1]<=0: continue
  cd=d(a,b,2)
  nb=(d(F[k-2],a,2)+d(b,F[k+1],2))/2
  same=a[-2]==b[-2]
  if cd>max(0.6,3*nb) : out.append(('CAM',b[0],round(cd,2),round(nb,2),a[-2],b[-2],a[-1],b[-1]))
  for pi in range(2):
    i=5+3*pi
    pd=d(a,b,i); pnb=(d(F[k-2],a,i)+d(b,F[k+1],i))/2
    if pd>max(0.8,3*pnb): out.append(('PAWN%d'%pi,b[0],round(pd,2),round(pnb,2),a[-1],b[-1]))
for o in out: print(o)
