"""Independent DXF consumer regression; no production Python dependency."""
import sys, math, json
import ezdxf
from ezdxf.math import Vec3

doc = ezdxf.readfile(sys.argv[1])
assert doc.units == 4
msp = doc.modelspace()
meshes = {e.dxf.layer: e for e in msp.query("MESH")}
assert set(meshes) == {"SUPPORTS", "DERIVED", "PIPES"}
assert len(msp.query("LINE")) == 1
assert msp.query("LINE")[0].dxf.layer == "UNRESOLVED"

def volume(e):
    points = [Vec3(v) for v in e.vertices]
    origin = points[0]
    total = 0.0
    incidence = {}
    for face in e.faces:
        assert len(face) == 3
        a, b, c = [points[i] - origin for i in face]
        total += a.dot(b.cross(c)) / 6
        for j in range(3):
            a, b = face[j], face[(j+1)%3]
            key = tuple(sorted((a,b)))
            count, winding = incidence.get(key, (0,0))
            incidence[key] = (count+1, winding+(1 if a<b else -1))
    assert all(v == (2,0) for v in incidence.values())
    return total * 1e-9

volumes = {k: volume(e) for k,e in meshes.items()}
assert math.isclose(volumes["SUPPORTS"], 0.000528, rel_tol=1e-5)
assert math.isclose(volumes["DERIVED"], 1/6000, rel_tol=1e-8)
assert math.isclose(volumes["PIPES"], math.pi*(.05**2-.045**2), rel_tol=.002)
assert list(meshes["DERIVED"].vertices[0]) == [12345,67,89]
arc = msp.query('ARC')[0]
assert arc.dxf.layer == 'ARC-YZ'
assert arc.dxf.extrusion.isclose(Vec3(1,0,0))
assert arc.start_point.isclose(Vec3(10,120,30))
assert arc.end_point.isclose(Vec3(10,20,130))
assert math.isclose(arc.dxf.radius,100)
circle = msp.query('CIRCLE')[0]
assert circle.ocs().to_wcs(circle.dxf.center).isclose(Vec3(50,60,70))
assert math.isclose(circle.dxf.radius,25)
guide = msp.query('POLYLINE')[0]
assert guide.is_3d_polyline
assert [tuple(v.dxf.location) for v in guide.vertices] == [(1,2,3),(4,5,6),(7,8,10)]
assert len(msp.query('INSERT')) == 0
assert any(e.dxf.layer=='BLOCK' and e.dxf.location.isclose(Vec3(11,22,33)) for e in msp.query('POINT'))
assert not doc.audit().errors
print("D04_INDEPENDENT_DXF "+json.dumps({"consumer":ezdxf.__version__,"meshes":len(meshes),"lineFallbacks":1,"volumesM3":volumes}))
