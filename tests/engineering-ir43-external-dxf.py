import sys, json
from pathlib import Path
import ezdxf
root=Path(sys.argv[1]);root.mkdir(parents=True,exist_ok=True)
if len(sys.argv)>2 and sys.argv[2]=='verify':
    for i,pair in enumerate(json.loads((root/'ledger.json').read_text())):
        doc=ezdxf.readfile(root/f'ir43-{i}-app.dxf')
        assert len(doc.modelspace())==2
        for row in pair:
            e=doc.entitydb[row['handle']];assert e.dxftype()==row['type']
            if row['type']=='LINE': assert abs(e.dxf.end.x-150)<1e-6
            elif row['type']=='CIRCLE': assert abs(e.dxf.radius-35)<1e-6
            elif row['type']=='ARC': assert abs(e.dxf.end_angle-120)<1e-6
            elif row['type']=='INSERT': assert abs(e.dxf.xscale-2)<1e-6 and abs(e.dxf.rotation-30)<1e-6
            elif row['type']=='LWPOLYLINE': assert abs(e.get_points('xy')[1][0]-150)<1e-6
            elif row['type']=='POLYLINE': assert abs(e.vertices[1].dxf.location.x-150)<1e-6
        print('IR43_EXTERNAL_REOPEN',i,'PASS')
else:
    ledger=[]
    for i in range(3):
        doc=ezdxf.new('R2000');m=doc.modelspace()
        if i==0:
            a=m.add_line((0,0,0),(100,0,0));b=m.add_circle((0,100,0),20)
        elif i==1:
            a=m.add_arc((0,0,0),40,0,90);block=doc.blocks.new('IR43');block.add_line((0,0),(30,0));b=m.add_blockref('IR43',(100,0,0))
        else:
            a=m.add_lwpolyline([(0,0),(100,0),(100,100)]);b=m.add_polyline3d([(0,0,0),(100,0,20),(100,100,40)])
        doc.saveas(root/f'ir43-{i}-base.dxf')
        if i==0: a.dxf.end=(125,0,0);b.dxf.radius=30
        elif i==1: a.dxf.end_angle=105;b.dxf.rotation=15;b.dxf.xscale=1.5
        else: a.set_points([(0,0),(125,0),(100,100)],format='xy');b.vertices[1].dxf.location=(125,0,20)
        doc.saveas(root/f'ir43-{i}-external.dxf')
        ledger.append([{'handle':e.dxf.handle,'type':e.dxftype()} for e in (a,b)])
    (root/'ledger.json').write_text(json.dumps(ledger))
