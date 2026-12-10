import sys
from pathlib import Path
import ezdxf
root=Path(sys.argv[1])
for name in ['rewrite','translation','definition','duplicate','rotation','removed','pipe-translation','scale','hidden-insert','thick-insert']:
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
    elif name=='hidden-insert': valve.dxf.invisible=1
    elif name=='thick-insert':
        # INSERT thickness is not a standard ezdxf INSERT attribute. Add an
        # actual native group 39 to the saved entity, then challenge decoder.
        pass
    doc.saveas(root/('ir20-'+name+'.dxf'))
    if name=='thick-insert':
        file=root/('ir20-'+name+'.dxf'); lines=file.read_text().splitlines()
        for i in range(0,len(lines)-1,2):
            if lines[i].strip()=='0' and lines[i+1].strip()=='INSERT':
                j=i+2
                while j<len(lines)-1 and lines[j].strip()!='0': j+=2
                lines[j:j]=[' 39','10.0']; break
        file.write_text('\n'.join(lines)+'\n')

for name in ['network-rewrite','network-translation','network-scale','network-body-edit']:
    doc=ezdxf.readfile(root/'ir24-network-original.dxf')
    rows=list(doc.modelspace().query('INSERT'))
    assert len(rows)==1 and not doc.audit().errors
    block=rows[0]
    if name=='network-translation': block.dxf.insert=(25,-50,100)
    elif name=='network-scale': block.dxf.xscale=2
    elif name=='network-body-edit':
        line=doc.blocks.get(block.dxf.name).query('LINE')[0]
        line.dxf.end=line.dxf.end+(0,0,250)
    doc.saveas(root/('ir24-'+name+'.dxf'))

for name in ['rewrite','translation','scale','duplicate']:
    doc=ezdxf.readfile(root/'ir25-elbow-original.dxf')
    msp=doc.modelspace()
    rows=list(msp.query('INSERT'))
    assert len(rows)==1 and not doc.audit().errors
    block=rows[0]
    assert len(doc.blocks.get(block.dxf.name))>=5
    if name=='translation': block.dxf.insert=(25,-50,100)
    elif name=='scale': block.dxf.xscale=2
    elif name=='duplicate': msp.add_blockref(block.dxf.name,(0,0,0))
    doc.saveas(root/('ir25-elbow-'+name+'.dxf'))

# Independent ezdxf writes an actual rotated network INSERT; only the whole
# explicitly mapped connected block can obtain that rigid edit authority.
doc=ezdxf.readfile(root/'ir25-elbow-original.dxf')
block=list(doc.modelspace().query('INSERT'))[0]
block.dxf.rotation=90
block.dxf.insert=(25,-50,100)
doc.saveas(root/'ir26-elbow-rotation.dxf')
