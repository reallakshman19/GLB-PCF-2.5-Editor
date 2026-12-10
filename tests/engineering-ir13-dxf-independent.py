"""Independent native DXF tube volume and topology audit (authored pipe spans only)."""
import sys, json, math
from pathlib import Path
import ezdxf
from ezdxf.math import Vec3
root=Path(sys.argv[1])
rows=[]
for case in json.loads((root/'ledger.json').read_text()):
    doc=ezdxf.readfile(root/(case['name']+'.dxf'))
    assert doc.units==4 and not doc.audit().errors, case['name']
    for p in case['expected']:
        matches=[e for e in doc.modelspace().query('MESH') if e.dxf.layer==p['layer']]
        assert len(matches)==1,(case['name'],p['layer'],len(matches))
        e=matches[0]; pts=[Vec3(v) for v in e.vertices]; origin=pts[0]; vol=0.; edges={}
        for face in e.faces:
            assert len(face)==3
            a,b,c=[pts[i]-origin for i in face]; vol+=a.dot(b.cross(c))/6
            for j in range(3):
                x,y=face[j],face[(j+1)%3]; k=tuple(sorted((x,y))); count,orientation=edges.get(k,(0,0)); edges[k]=(count+1,orientation+(1 if x<y else -1))
        assert all(v==(2,0) for v in edges.values()),(case['name'],p['layer'],'non-manifold tube')
        expected=math.pi/4*(p['odMm']**2-(p['odMm']-2*p['wallMm'])**2)*p['lengthMm']
        assert math.isclose(vol,expected,rel_tol=.002),(case['name'],p['layer'],vol,expected)
        rows.append({'model':case['name'],'layer':p['layer'],'volumeMm3':vol,'handCalcMm3':expected})
print('IR13_EXTERNAL_DXF '+json.dumps({'models':6,'pipeSolids':len(rows),'reader':ezdxf.__version__,'rows':rows}))
