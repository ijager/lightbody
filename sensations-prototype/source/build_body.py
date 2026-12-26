"""Builds body.js from MakeHuman's CC0 base mesh: neutral blend, eyes closed, arms lowered."""
import json,sys,base64,numpy as np
ROLL=float(sys.argv[4]) if len(sys.argv)>4 else 0.
R=sys.argv[1]; OUT=sys.argv[2]; D=R+'/makehuman/data/'
V=[];F=[];g=None
for l in open(D+'3dobjs/base.obj') if len(sys.argv)<4 else open(sys.argv[3]):
    if l.startswith('v '): V.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g=l.split()[1]
    elif l.startswith('f ') and g=='body': F.append([int(t.split('/')[0])-1 for t in l.split()[1:]])
V=np.array(V)
def add(f,w):
    for l in open(D+'targets/'+f+'.target'):
        if l[0]=='#' or not l.strip(): continue
        i,x,y,z=l.split(); V[int(i)]+=w*np.array([float(x),float(y),float(z)])
E=['african','asian','caucasian']
for s in ['female','male']:
    for e in E: add(f'macrodetails/{e}-{s}-young',.5/3)
    add(f'macrodetails/universal-{s}-young-averagemuscle-averageweight',.5)
    add(f'macrodetails/proportions/{s}-young-averagemuscle-averageweight-idealproportions',.35)
for e in E:
    for s in ['left','right']: add(f'expression/units/{e}/eye-{s}-closure',1/3)
add('breast/nipple-point-decr',1); add('breast/nipple-size-decr',1)
sk=json.load(open(D+'rigs/default.mhskel')); W=json.load(open(D+'rigs/default_weights.mhw'))['weights']
J=lambda n:V[sk['joints'][n]].mean(0)
bones=sk['bones']
joints={k:J(k+'____head') for k in bones}
def anc(b):
    while b: yield b; b=bones[b]['parent']
def rot(a): c,s=np.cos(a),np.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1]])
def mul(A,B): return (A[0]@B[0],A[0]@B[1]+A[1])
def about(p,R): return (R,p-R@p)
M={}
for S,sg in (('L',1),('R',-1)):
    d=joints['wrist.'+S]-joints['upperarm01.'+S]; ang=np.degrees(np.arctan2(abs(d[0]),-d[1])); turn=np.radians(ang-13)*-sg
    print(S,'arm angle from vertical',ang)
    M['shoulder01.'+S]=about(joints['shoulder01.'+S],rot(.3*turn)); M['upperarm01.'+S]=about(joints['upperarm01.'+S],rot(.7*turn))
for S,sg in (('L',1),('R',-1)): M['upperleg01.'+S]=about(joints['upperleg01.'+S],rot(np.radians(-4.5)*sg))
Bd=np.unique(np.concatenate([np.array(f) for f in F])); used=Bd
nb={}
for f in F:
    for i,j in zip(f,f[1:]+f[:1]): nb.setdefault(i,set()).add(j); nb.setdefault(j,set()).add(i)
# smooth away fine chest and groin detail so the figure stays neutral
r0=V[used,1].min(); r1=V[used,1].max()-r0
def soft(i):
    x,y,z=V[i]/10; y=(V[i][1]-r0)/r1
    return (.66<y<.80 and abs(x)<.17 and z>0) or (.44<y<.53 and abs(x)<.09)
sel=[i for i in used if soft(i)]
for _ in range(14):
    U=V.copy()
    for i in sel: U[i]=.5*V[i]+.5*V[list(nb[i])].mean(0)
    V=U
REST=V.copy()
def skin(G):
    """G(bone) gives (R,t). Blends the bones' movements by the MakeHuman weights."""
    N=np.zeros_like(V); tw=np.zeros(len(V))
    for b,ws in W.items():
        if b not in bones: continue
        T=G(b); i=np.array([w[0] for w in ws],int); w=np.array([w[1] for w in ws])
        N[i]+=w[:,None]*(REST[i]@T[0].T+T[1]); tw[i]+=w
    ok=tw>1e-6; O=REST.copy(); O[ok]=N[ok]/tw[ok,None]; return O
def standG(b):
    T=(np.eye(3),np.zeros(3))
    for a in reversed(list(anc(b))):
        if a in M: T=mul(T,M[a])
    return T
STAND=skin(standG)

# ---- seated, cross-legged: legs and arms are placed joint by joint, the torso stays as it is
unit=lambda v:v/np.linalg.norm(v)
def turn_(ax,t):
    x,y,z=unit(ax); K=np.array([[0,-z,y],[z,0,-x],[-y,x,0]]); return np.eye(3)+np.sin(t)*K+(1-np.cos(t))*K@K
def swing(a,b):
    a,b=unit(a),unit(b); c=np.cross(a,b); return np.eye(3) if np.linalg.norm(c)<1e-8 else turn_(c,np.arccos(np.clip(a@b,-1,1)))
def frame(d,ax):
    y=-unit(d); x=unit(ax-(ax@y)*y); return np.stack([x,y,np.cross(x,y)],1)
def twist(R,d0):
    """splits R into a swing of direction d0 and a twist about it; returns (swing, angle, axis after)"""
    d1=R@unit(d0); S=swing(d0,d1); Q=R@S.T; ang=np.arctan2(((Q-Q.T)[[2,0,1],[1,2,0]]/2)@d1,(np.trace(Q)-1)/2); return S,ang,d1
SG={}
def put(b,R,new): SG[b]=(R,new-R@joints[b])
X=np.array([1.,0,0])
for S,sg in (('L',1),('R',-1)):
    j=lambda n:joints[n+'.'+S]
    hip,knee,ank=j('upperleg01'),j('lowerleg01'),j('foot'); a,b=np.linalg.norm(knee-hip),np.linalg.norm(ank-knee)
    out=lambda x,y,z:np.array([sg*x,y,z],float)
    front=S=='L'
    kn=hip+a*unit(out(.80,.035,.60) if front else out(.84,.035,.52))
    an=kn+b*unit(out(-1,-.09,.20) if front else out(-1,-.09,-.13))
    d1,d2=kn-hip,an-kn; ax=np.cross(d1,d2)
    R1=frame(d1,ax)@frame(knee-hip,X).T; R2=frame(d2,ax)@frame(ank-knee,X).T
    Sw,t,dn=twist(R1,knee-hip)
    half=turn_(dn,.45*t)@Sw
    put('upperleg01.'+S,half,hip); put('upperleg02.'+S,R1,hip+half@(j('upperleg02')-hip)); put('lowerleg01.'+S,R2,kn)
    put('foot.'+S,turn_(ax,np.radians(48))@R2,an)
    sh,el,wr=j('upperarm01'),j('lowerarm01'),j('wrist'); a,b=np.linalg.norm(el-sh),np.linalg.norm(wr-el)
    tgt=kn+out(-.85,.92,-.45); d=tgt-sh; L=min(np.linalg.norm(d),(a+b)*.985); d=unit(d); tgt=sh+d*L
    c=(a*a+L*L-b*b)/(2*a*L); pole=out(.75,-.2,-.6); pole=unit(pole-(pole@d)*d); e2=sh+d*a*c+pole*a*np.sqrt(1-c*c)
    A1=swing(el-sh,e2-sh); A2=swing(A1@(wr-el),tgt-e2)@A1
    put('upperarm01.'+S,A1,sh); put('lowerarm01.'+S,A2,e2)
    mid=j('finger3-1'); roll=turn_(tgt-e2,np.radians(ROLL*sg)) ; H2=roll@A2
    put('lowerarm02.'+S,turn_(tgt-e2,np.radians(ROLL*.5*sg))@A2,e2+A2@(j('lowerarm02')-el))
    put('wrist.'+S,swing(H2@(mid-wr),out(.22,-.33,.85))@H2,tgt)
I0=(np.eye(3),np.zeros(3))
def sitG(b):
    for a in anc(b):
        if a in SG: return SG[a]
    return I0
SIT=skin(sitG)
# delta mush: smooth the bent joints, then put the resting surface detail back
E_=np.array([(i,j) for i in nb for j in nb[i]]); deg=np.bincount(E_[:,0],minlength=len(V)).clip(1)[:,None]
def relax(A,n=24):
    for _ in range(n):
        Z=np.zeros_like(A); np.add.at(Z,E_[:,0],A[E_[:,1]]); A=np.where(deg>0,.4*A+.6*Z/deg,A)
    return A
tri=np.array([t for f in F for t in ([f[0],f[1],f[2]],[f[0],f[2],f[3]] if len(f)==4 else [f[0],f[1],f[2]])])
one=np.zeros(len(V),int); one[E_[:,0]]=E_[:,1]
def frames(A):
    c=np.cross(A[tri[:,1]]-A[tri[:,0]],A[tri[:,2]]-A[tri[:,0]]); n=np.zeros_like(A)
    for k in range(3): np.add.at(n,tri[:,k],c)
    n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12; t=A[one]-A; t-=(t*n).sum(1,keepdims=True)*n; t/=np.linalg.norm(t,axis=1,keepdims=True)+1e-12
    return np.stack([t,np.cross(n,t),n],2)
r_,p_=relax(REST),relax(SIT)
delta=np.einsum('nji,nj->ni',frames(r_),REST-r_); SIT2=p_+np.einsum('nij,nj->ni',frames(p_),delta)
hold=np.ones(len(V))  # hands and feet keep their exact shape
for bn,ws in W.items():
    if any(k in bn for k in ('finger','metacarpal','wrist','toe','foot')):
        for i,w in ws: hold[i]-=w
hold=hold.clip(0,1)[:,None]; SIT=hold*SIT2+(1-hold)*SIT
y0=STAND[used,1].min(); V=(STAND-[0,y0,0])/10; H=V[used,1].max(); print('height',H)
ys0=SIT[used,1].min(); VS=(SIT-[0,ys0,0])/10; LIFT=(y0-ys0)/10; print('torso moves by',LIFT,'seated',VS[used].min(0),VS[used].max(0))
jn={k:(joints[k]-[0,y0,0])/10 for k in joints}
ix=-np.ones(len(V),int); ix[used]=np.arange(len(used)); P=V[used]; PS=VS[used]
T=[]
for f in F:
    f=ix[f]; T.append([f[0],f[1],f[2]])
    if len(f)==4: T.append([f[0],f[2],f[3]])
T=np.array(T,'<u2'); lo=P.min(0); sc=(P.max(0)-lo)/65535; Q=np.round((P-lo)/sc).astype('<u2')
print(len(P),len(T),P.min(0),P.max(0))
# landmarks, measured on the mesh
def near(y,front):
    q=P[(abs(P[:,1]-y)<.012)&(abs(P[:,0])<.02)]; return q[:,2].max() if front else q[:,2].min()
ys=np.linspace(jn['root'][1]-.02,jn['head'][1]+.03,14)
b=[near(y,False) for y in ys]; f_=[near(y,True) for y in ys]
for y,a,c in zip(ys,b,f_): print(round(y/H,3),round(a,3),round(c,3))
json.dump(dict(H=H,ys=list(ys),back=b,front=f_),open('/tmp/w/src/land.json','w'))
np.savez('/tmp/w/src/p.npz',P=P,T=T)
lo2=PS.min(0); sc2=(PS.max(0)-lo2)/65535; Q2=np.round((PS-lo2)/sc2).astype('<u2')
e=lambda a:base64.b64encode(a.tobytes()).decode()
open(OUT,'w').write('// Body mesh made from the MakeHuman base mesh (CC0 1.0, makehumancommunity.org).\n// Each pose has 16-bit positions: metres = lo + value * step. lift is how far\n// the torso sits above its standing height, so sensations can follow it. Built by build_body.py.\n'
 +'export default '+json.dumps(dict(poses=dict(stand=dict(lift=0,lo=lo.tolist(),step=sc.tolist(),positions=e(Q)),sit=dict(lift=LIFT,lo=lo2.tolist(),step=sc2.tolist(),positions=e(Q2))),triangles=e(T))).replace(', "',',\n"')+';\n')
