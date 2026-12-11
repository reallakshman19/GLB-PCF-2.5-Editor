import json,sys
from pathlib import Path
import ezdxf
from ezdxf.math import Vec3
root=Path(sys.argv[1])
for case in json.loads((root/'nozzle-ledger.json').read_text()):
    doc=ezdxf.readfile(root/f"nozzle-{case['i']}.dxf")
    assert doc.units==4 and not doc.audit().errors
    meshes=list(doc.modelspace().query('MESH'));assert len(meshes)==2
    for mesh in meshes:
        vertices=[Vec3(p) for p in mesh.vertices];edges={};vol=0.
        for face in mesh.faces:
            assert len(face)==3
            p,q,r=[vertices[i]-vertices[0] for i in face]
            vol+=p.dot(q.cross(r))/6
            for a,b in zip(face,(*face[1:],face[0])):
                k=tuple(sorted((a,b)));n,s=edges.get(k,(0,0));edges[k]=(n+1,s+(1 if a<b else -1))
        assert vol>0 and all(x==(2,0) for x in edges.values()),(case['i'],vol)
    doc.saveas(root/f"external-{case['i']}.dxf")
    print('CM_A6_EZDXF_WALL',case['i'],'PASS')
