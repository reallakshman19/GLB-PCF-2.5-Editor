"""Independent ezdxf native mesh incidence and engineering volume controls.
Fixture dimensions are explicit authored benchmark inputs, not code-certified catalogue values.
"""
import sys, json, math
from pathlib import Path
import ezdxf
from ezdxf.math import Vec3
root=Path(sys.argv[1])
rows=[]
pi=math.pi
def dist(a,b):
    return math.sqrt(sum((a[k]-b[k])**2 for k in 'xyz'))
def area(od,inner):
    return pi/4*(od**2-inner**2)
def frustum(da,db,length):
    return pi*length/12*(da**2+da*db+db**2)
def intersection(radius,branch):
    # Independent midpoint integration across the branch cross-section.
    n=20000
    step=2*branch/n
    return sum(2*math.sqrt(max(0,branch**2-z*z))*math.sqrt(max(0,radius**2-z*z))*step for z in (-branch+(i+.5)*step for i in range(n)))
def fitting_volume(f):
    g=f['geometry']; t=f['type']
    if t=='SUPPORT':
        # Two axis-aligned explicit box sections, subtract their common volume.
        a,b=[[float(x) for x in s.split(',')] for s in g['supportAssemblySections'].split(';')]
        overlap=1
        for i in range(3):
            overlap*=max(0,min(a[i]+a[i+3]/2,b[i]+b[i+3]/2)-max(a[i]-a[i+3]/2,b[i]-b[i+3]/2))
        return math.prod(a[3:])+math.prod(b[3:])-overlap
    a,b=g['ep1'],g['ep2']; length=dist(a,b)
    if t=='GASKET': return area(g['gasketOdMm'],g['gasketBoreMm'])*g['gasketThicknessMm']
    if t=='BLIND-FLANGE': return area(g['flangeOdMm'],0)*g['flangeThicknessMm']
    if t=='FLANGE':
        bore=g['flangeBoreMm']; plate=g['flangeThicknessMm']; hub=g['flangeHubLengthMm']
        return area(g['flangeOdMm'],bore)*plate+frustum(g['flangeHubBaseOdMm'],g['flangeHubEndOdMm'],hub)-area(bore,0)*hub
    if t=='VALVE':
        body,end,bore=g['valveBodyOdMm'],g['valveEndOdMm'],g['valveBoreMm']; body_len,end_len=g['valveBodyLengthMm'],g['valveEndLengthMm']
        transition=(length-body_len-2*end_len)/2
        return 2*area(end,0)*end_len+area(body,0)*body_len+2*frustum(end,body,transition)-area(bore,0)*length
    if 'REDUCER' in t:
        axis=g['reducerAxis']; axial=sum((b[k]-a[k])*axis[k] for k in 'xyz')/math.sqrt(sum(axis[k]**2 for k in 'xyz'))
        D,d=g['odMm'],g['reducerSmallOdMm']
        return frustum(D,d,axial)-frustum(D-2*g['wallThicknessMm'],d-2*g['reducerSmallWallThicknessMm'],axial)
    if t=='ELBOW':
        c=g['cp']; u=[c[k]-a[k] for k in 'xyz']; v=[b[k]-c[k] for k in 'xyz']; tangent=math.hypot(*u)
        angle=math.acos(max(-1,min(1,sum(x*y for x,y in zip(u,v))/(tangent*math.hypot(*v)))))
        radius=tangent/math.tan(angle/2)
        return area(g['odMm'],g['odMm']-2*g['wallThicknessMm'])*radius*angle
    if t=='TEE':
        h=dist(g['cp'],g['bp']); R=g['odMm']/2; r=g['branchOdMm']/2
        I=R-g['wallThicknessMm']; j=r-g['branchWallThicknessMm']
        return pi*(R*R*length+r*r*h)-intersection(R,r)-(pi*(I*I*length+j*j*h)-intersection(I,j))
    raise AssertionError(t)
def solid_volume(e):
    pts=[Vec3(v) for v in e.vertices]; origin=pts[0]; vol=0.; edges={}
    for face in e.faces:
        assert len(face)==3
        a,b,c=[pts[i]-origin for i in face]; vol+=a.dot(b.cross(c))/6
        for j in range(3):
            x,y=face[j],face[(j+1)%3]; k=tuple(sorted((x,y))); count,orientation=edges.get(k,(0,0)); edges[k]=(count+1,orientation+(1 if x<y else -1))
    assert all(v==(2,0) for v in edges.values()),('non-manifold',e.dxf.layer)
    return vol
for case in json.loads((root/'ledger.json').read_text()):
    doc=ezdxf.readfile(root/(case['name']+'.dxf'))
    assert doc.units==4 and not doc.audit().errors,case['name']
    # Read the native named object, not the editor reader or a text regex.
    record=doc.rootdict.get('GLBPCF_ENGINEERING_PROJECT')
    assert record is not None and record.dxftype()=='XRECORD',case['name']
    envelope=json.loads(''.join(tag.value for tag in record.tags if tag.code==1))
    assert envelope['schema']=='engineering-dxf-project/v1',case['name']
    assert json.loads(envelope['payload'])['model']==case['model'],case['name']
    doc.saveas(root/(case['name']+'.rewrite.dxf'))
    if case['name']=='eccentric-fixed':
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));changed.modelspace().query('MESH')[0].translate(1,0,0);changed.saveas(root/'changed-geometry.dxf')
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));mesh=changed.modelspace().query('MESH')[0];mesh.creases=[1.0]+[0.0]*(len(mesh.edges)-1);changed.saveas(root/'changed-crease.dxf')
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));changed.units=1;changed.saveas(root/'changed-units.dxf')
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));changed.modelspace().add_line((1,2,3),(4,5,6));changed.saveas(root/'added-line.dxf')
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));changed.modelspace().query('MESH')[0].dxf.layer='OTHER';changed.saveas(root/'changed-layer.dxf')
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));del changed.rootdict['GLBPCF_ENGINEERING_PROJECT'];changed.saveas(root/'stripped-record.dxf')
    if case['name']=='multi-route-support':
        changed=ezdxf.readfile(root/(case['name']+'.dxf'));span=next(e for e in changed.modelspace().query('MESH') if e.dxf.layer=='PIPE-B');span.translate(0,0,250);changed.saveas(root/'connected-span-displaced.dxf')
    print('IR17_EXTERNAL_PROJECT '+json.dumps({'model':case['name'],'reader':ezdxf.__version__,'routes':len(case['model']['routes']),'components':len(case['model']['components']),'connections':len(case['model']['connections'])}))
    checks=[(p['layer'],'PIPE',area(p['odMm'],p['odMm']-2*p['wallMm'])*p['lengthMm']) for p in case['expected']]
    checks += [(f['layer'],f['type'],fitting_volume(f)) for f in case['fittings']]
    assert case['metrics']['unresolved']==case['metrics']['omitted']==0,(case['name'],case['warnings'])
    assert len(doc.modelspace().query('MESH'))==len(checks),(case['name'],len(checks))
    for layer,kind,expected in checks:
        matches=[e for e in doc.modelspace().query('MESH') if e.dxf.layer==layer]
        assert len(matches)==1,(case['name'],layer,len(matches))
        vol=solid_volume(matches[0]); error=abs(vol/expected-1)
        assert math.isclose(vol,expected,rel_tol=.005 if kind=='TEE' else .002),(case['name'],layer,vol,expected)
        rows.append({'model':case['name'],'layer':layer,'kind':kind,'volumeMm3':vol,'handCalcMm3':expected,'relativeError':error})
print('IR14_EXTERNAL_DXF '+json.dumps({'models':6,'pipeSolids':sum(r['kind']=='PIPE' for r in rows),'fittingSolids':sum(r['kind']!='PIPE' for r in rows),'reader':ezdxf.__version__,'rows':rows}))
