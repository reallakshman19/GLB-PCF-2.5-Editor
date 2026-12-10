import sys
from pathlib import Path
import ezdxf
root=Path(sys.argv[1])
for name in ['rewrite','translation','definition','duplicate','rotation','removed','pipe-translation','scale']:
    doc=ezdxf.readfile(root/'ir20-original.dxf')
    msp=doc.modelspace()
    rows=list(msp.query('INSERT'))
    assert len(rows)==3 and not doc.audit().errors
    valve=next(e for e in rows if e.dxf.name=='GLBPCF_OCC_2')
    assert len(doc.blocks.get(valve.dxf.name))>=2
    if name=='translation': valve.dxf.insert=(25,50,75)
    elif name=='definition':
        line=doc.blocks.get(valve.dxf.name).query('LINE')[0]
        line.dxf.end=line.dxf.end+(10,0,0)
    elif name=='duplicate': msp.add_blockref(valve.dxf.name,(0,0,0))
    elif name=='rotation': valve.dxf.rotation=45
    elif name=='removed': msp.delete_entity(valve)
    elif name=='pipe-translation': next(e for e in rows if e.dxf.name=='GLBPCF_OCC_3').dxf.insert=(10,-20,30)
    elif name=='scale': next(e for e in rows if e.dxf.name=='GLBPCF_OCC_3').dxf.xscale=2
    doc.saveas(root/('ir20-'+name+'.dxf'))
