import json, sys, math
from pathlib import Path
import ezdxf
from ezdxf.math import Vec3
root=Path(sys.argv[1])
def xyz(p): return Vec3(p['x'],p['y'],p['z'])
def intersection(o,d,a,b,c):
    e1=b-a;e2=c-a;h=d.cross(e2);det=e1.dot(h)
    if abs(det)<1e-10:return None
    s=o-a;u=s.dot(h)/det
    if u<-1e-8 or u>1+1e-8:return None
    q=s.cross(e1);v=d.dot(q)/det
    if v<-1e-8 or u+v>1+1e-8:return None
    t=e2.dot(q)/det
    return t if t>1e-6 else None
for case in json.loads((root/'nozzle-ledger.json').read_text()):
    doc=ezdxf.readfile(root/f"nozzle-{case['i']}.dxf")
    assert doc.units==4 and not doc.audit().errors
    meshes=list(doc.modelspace().query('MESH'));assert len(meshes)==case.get('meshCount',2)
    rays=[]
    for bore in case.get('bores',[case]):
        a,b=xyz(bore['root']),xyz(bore['face']);d=(b-a).normalize();o=a-80*d;distance=(b-o).magnitude+20;rays.append((o,d,distance))
    for m in meshes:
        v=[Vec3(x) for x in m.vertices];inc={};vol=0.
        for face in m.faces:
            assert len(face)==3
            p,q,r=[v[i] for i in face];vol+=(p-v[0]).dot((q-v[0]).cross(r-v[0]))/6
            for o,d,distance in rays:
                hit=intersection(o,d,p,q,r);assert hit is None or hit>distance,('bore obstructed',case['i'],m.dxf.layer,hit)
            for j in range(3):
                x,y=face[j],face[(j+1)%3];key=tuple(sorted((x,y)));n,s=inc.get(key,(0,0));inc[key]=(n+1,s+(1 if x<y else -1))
        assert all(x==(2,0) for x in inc.values()),('mesh incidence',case['i'],m.dxf.layer)
        assert vol>0,('nonpositive wall volume',case['i'],m.dxf.layer)
    print('IR44_NOZZLE_MESH',case['i'],'PASS')
