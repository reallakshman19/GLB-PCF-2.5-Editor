import sys,json,math
from pathlib import Path
import ezdxf
from ezdxf.math import Vec3
root=Path(sys.argv[1]);root.mkdir(parents=True,exist_ok=True)
axes=[(1,0,0),(0,1,0),(0,0,1)];angles=[30,90,180,270];pivot=Vec3(7,-3,11)
def turn(p,axis,angle):
    v=Vec3(p)-pivot;k=Vec3(axis);a=math.radians(angle)
    return pivot+v*math.cos(a)+k.cross(v)*math.sin(a)+k*(k.dot(v)*(1-math.cos(a)))
if len(sys.argv)>2 and sys.argv[2]=='verify':
    for row in json.loads((root/'ledger.json').read_text()):
        doc=ezdxf.readfile(root/f"{row['id']}-app.dxf");a,b=[doc.entitydb[h] for h in row['handles']]
        assert a.dxftype()=='LINE' and b.dxftype()=='CIRCLE'
        for actual,expected in [(a.dxf.start,turn((12,4,20),row['axis'],row['angle'])),(a.dxf.end,turn((80,30,12),row['axis'],row['angle'])),(b.ocs().to_wcs(b.dxf.center),turn((20,40,12),row['axis'],row['angle']))]:
            assert (Vec3(actual)-expected).magnitude<1e-6,(row,actual,expected)
        assert abs(b.dxf.radius-13)<1e-7
        expected_normal=turn(pivot+Vec3(0,0,1),row['axis'],row['angle'])-pivot
        assert (Vec3(b.dxf.extrusion).normalize()-expected_normal).magnitude<1e-6,(row,b.dxf.extrusion,expected_normal)
        print('R06_EXTERNAL_REOPEN',row['id'],'PASS')
else:
    ledger=[]
    for ai,axis in enumerate(axes):
        for angle in angles:
            i=f'{ai}-{angle}';d=ezdxf.new('R2000');m=d.modelspace();a=m.add_line((12,4,20),(80,30,12));b=m.add_circle((20,40,12),13)
            d.saveas(root/f'{i}-source.dxf');ledger.append(dict(id=i,axis=axis,angle=angle,handles=[a.dxf.handle,b.dxf.handle]))
    (root/'ledger.json').write_text(json.dumps(ledger))
