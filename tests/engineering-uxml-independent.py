# Independent standard-library XML/JSON reader; does not import editor or PCD code.
import json, sys
from pathlib import Path
from xml.etree import ElementTree as ET
def read(path):
    root=ET.parse(path).getroot()
    assert root.tag=='UXML'
    def rows(section):
        return [json.loads(x.attrib['data']) for x in root.findall(section+'/Item')]
    c=rows('Components');a=rows('Anchors');p=rows('Ports')
    ids={x['id'] for x in c};aid={x['id'] for x in a}
    assert len(ids)==len(c) and len(aid)==len(a)
    assert all(x['componentId'] in ids for x in a)
    assert all(set(x['anchorIds'])<=aid for x in c)
    assert all(x['componentId'] in ids and x['anchorId'] in aid for x in p)
    return {x['id']:x for x in c},{x['id']:x for x in a}
def check(c,a):
    assert len(c)==3 and 'T1' not in c and {'P1','S1'}<=set(c)
    assert c['P1']['derived']['engineeringAttributes']['MATERIAL']=='A106 B'
    other=next(x for k,x in c.items() if k not in ('P1','S1'))
    pts=[a[i]['point'] for i in other['anchorIds']]
    assert sorted(p['x'] for p in pts)==[0,800] and all(p['y']==2000 for p in pts)
    assert a['P1:EP2']['point']['x']==1000
folder=Path(sys.argv[1]);source=read(folder/'source.uxml');assert len(source[0])==3 and 'T1' in source[0]
one=read(folder/'cycle1.uxml');two=read(folder/'cycle2.uxml')
for c,a in (one,two):check(c,a)
assert set(one[0])==set(two[0]) and set(one[1])==set(two[1])
# Deliberate false geometry must fail the independent checker.
mutant=json.loads(json.dumps(two[1]));mutant['P1:EP2']['point']['x']=999
try:check(two[0],mutant)
except AssertionError:pass
else:raise AssertionError('checker missed deliberately wrong endpoint')
print('UXML_INDEPENDENT: two serialized cycles, identities, deletion, material, added geometry and negative control passed')
