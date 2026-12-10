import sys
from pathlib import Path
import ezdxf
root=Path(sys.argv[1])
for name,kind in [('arc','ARC'),('text','TEXT'),('polyline','POLYLINE')]:
    doc=ezdxf.readfile(root/('ir19-'+name+'.dxf'))
    entities=list(doc.modelspace().query(kind))
    assert len(entities)==1,(name,[e.dxftype() for e in doc.modelspace()])
    doc.saveas(root/('ir19-'+name+'-rewrite.dxf'))
    entity=entities[0]
    if kind=='ARC':
        entity.dxf.radius += 1
    elif kind=='TEXT':
        entity.dxf.text += ' EDIT'
    else:
        vertex=entity.vertices[1]
        vertex.dxf.location=vertex.dxf.location+(0,0,1)
    doc.saveas(root/('ir19-'+name+'-changed.dxf'))
