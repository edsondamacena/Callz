import numpy as np,sys
SR=48000; D="./"
x=np.fromfile(D+"soft.f32",dtype=np.float32); y=np.fromfile(D+"out-"+sys.argv[1]+".f32",dtype=np.float32)[:len(x)]
lag=int(.01*SR); y=np.concatenate([y[lag:],np.zeros(lag,np.float32)])
w=int(.05*SR)
def frames(a): return np.array([np.sqrt(np.mean(a[i:i+w]**2)) for i in range(0,len(a)-w,w)])
fx,fy=frames(x),frames(y)
sp=20*np.log10(fx+1e-9)>-60
for name,sl in [("1a metade (normal)",slice(0,len(fx)//2)),("2a metade (-12 dB)",slice(len(fx)//2,None))]:
    m=sp[sl]; kept=(fy[sl][m]>0.5*fx[sl][m]).mean()*100
    print(f"{name}: trechos de fala que passaram {kept:.0f}%")
