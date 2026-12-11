// Pure CEG publication path; no import, catalogue or renderer dependencies.
import {fromCeg,toUxmlXml} from '../../vendor/pipe-component-data/src/index.js';
export function cegToUxmlXml(ceg) {
  if (!ceg) throw new Error('cegToUxmlXml: no CEG provided');
  const adapter=fromCeg(ceg),byAnchor=new Map(adapter.anchors.map(a=>[a.id,a.componentId])),byComponent=new Map(adapter.components.map(c=>[c.id,c]));
  // Vendor adapter rebuilds internal ports but has no CEG link mapping.
  // Preserve explicit links through its structured Derived payload; anchor
  // ID arrays are rewritten by the vendor namespace importer.
  const linksByOwner=new Map();
  for(const link of ceg.topologyLinks||[]){
    const anchorIds=[...new Set(link.anchorIds||[])],owner=byAnchor.get(anchorIds.find(id=>byAnchor.has(id)));
    if(!owner)continue;
    if(!linksByOwner.has(owner))linksByOwner.set(owner,[]);
    linksByOwner.get(owner).push({...link,anchorIds});
  }
  for(const c of adapter.components){
    const original=ceg.components?.[c.id];
    if(original?.derived?.engineeringAttributes){c.derived={...c.derived,engineeringAttributes:{...original.derived.engineeringAttributes}};}
    if(original?.derived?.engineeringGeometry){
      // The vendored adapter may carry an older imported Derived envelope.
      // The current canonical geometry, not that source snapshot, owns edits.
      c.derived={...c.derived,engineeringGeometry:original.derived.engineeringGeometry};
    }
    if(original?.type==='DERIVED-SOLID')c.derived={...c.derived,engineeringOriginalType:original.type};
    if(c.derived?.engineeringTopologyLinks||linksByOwner.has(c.id)){
      c.derived={...c.derived};delete c.derived.engineeringTopologyLinks;
      if(linksByOwner.has(c.id))c.derived.engineeringTopologyLinks=linksByOwner.get(c.id);
    }
  }
  return toUxmlXml(adapter);
}

