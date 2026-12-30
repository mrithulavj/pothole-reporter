"""Error analysis for docs/REPORT.md: bootstrap intervals, recall by size, false-positive type.

usage: analyse.py <data.npz> <pothole.onnx>   (assumes the shipped 0.25 threshold)
"""
import sys
import numpy as np, onnxruntime as ort
d=np.load(sys.argv[1]); o=ort.SessionOptions(); o.intra_op_num_threads=4
s=ort.InferenceSession(sys.argv[2],o)
X=d['test_x']; Y=np.split(d['test_y'],np.cumsum(d['test_n'])[:-1])
def iou(a,B):
    i=(np.minimum(a[2:],B[:,2:])-np.maximum(a[:2],B[:,:2])).clip(0).prod(1); return i/((a[2:]-a[:2]).prod()+(B[:,2:]-B[:,:2]).prod(1)-i+1e-9)
per=[];sz=[];fp_loose=0;fpn=0
for x,y in zip(X,Y):
    p=s.run(None,{'images':x.transpose(2,0,1)[None].astype(np.float32)})[0][0]; c=p[:,4]*p[:,5]; k=c>.02;p,c=p[k],c[k]
    b=np.concatenate([p[:,:2]-p[:,2:4]/2,p[:,:2]+p[:,2:4]/2],1);keep=[]
    for i in np.argsort(-c):
        if not keep or iou(b[i],b[keep]).max()<=.45: keep.append(i)
    b,c=b[keep],c[keep]; g=np.concatenate([y[:,:2]-y[:,2:]/2,y[:,:2]+y[:,2:]/2],1);used=set();q=[]
    for bb,cc in zip(b,c):
        v0=iou(bb,g);v=v0.copy()
        if used:v[list(used)]=0
        j=int(v.argmax());ok=v[j]>=.5
        if ok:used.add(j)
        q.append((cc,ok))
        if cc>=.25:
            if ok: pass
            else: fpn+=1; fp_loose+=v0.max()>=.1
    u=set()
    for bb,cc in zip(b,c):
        if cc<.25: continue
        v=iou(bb,g)
        if u: v[list(u)]=0
        if v.max()>=.5:u.add(int(v.argmax()))
    for j in range(len(y)): sz.append((max(y[j,2:]),j in u))
    per.append((np.array(q,float).reshape(-1,2),len(y)))
def m(idx):
    R=np.concatenate([per[i][0] for i in idx]);n=sum(per[i][1] for i in idx);R=R[np.argsort(-R[:,0])];tp=R[:,1].cumsum();r=tp/n;p=tp/np.arange(1,len(R)+1);P=np.maximum.accumulate(p[::-1])[::-1]
    k=R[:,0]>=.25;return float((np.diff(np.r_[0,r])*P).sum()),R[k,1].sum()/k.sum(),R[k,1].sum()/n,int(R[k,1].sum()),int(k.sum()),n
print('point',m(range(len(per))));rng=np.random.default_rng(0)
B=np.array([m(rng.integers(0,len(per),len(per)))[:3] for _ in range(1000)]);print('ci95',np.percentile(B,[2.5,97.5],axis=0).round(3))
sz=np.array(sz,float)
for lo,hi in((0,32),(32,96),(96,999)):
    q=sz[(sz[:,0]>=lo)&(sz[:,0]<hi)];print(lo,hi,len(q),q[:,1].mean().round(3))
print('fp',fpn,'of which overlap a labelled hole (IoU .1-.5)',int(fp_loose))
