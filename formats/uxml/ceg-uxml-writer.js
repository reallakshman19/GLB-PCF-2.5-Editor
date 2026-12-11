// Pure CEG publication path; no import, catalogue or renderer dependencies.
import {indexedNativeAdapter} from './indexed-native-adapter.js';
import {compactNativeEnvelope} from './compact-native-envelope.js';
import {nativeXmlBlob,nativeXmlChunks} from './native-xml-stream.js';
import {writeNativePortLinks} from './native-port-topology.js';
import {writeNativeSupportHosts} from './native-support-hosts.js';
import {writeNativeSourceMetadata} from './native-source-metadata.js';
import {publishNativeDocumentMetadata} from './native-unit-authority.js';
import {liveNativeProcessAttributes} from './native-process-publication.js';
export function prepareNativeUxmlAdapter(ceg) {
  if (!ceg) throw new Error('cegToUxmlXml: no CEG provided');
  const adapter=publishNativeDocumentMetadata(indexedNativeAdapter(ceg),ceg),byAnchor=new Map(adapter.anchors.map(a=>[a.id,a.componentId])),byComponent=new Map(adapter.components.map(c=>[c.id,c]));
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
    // Preserve current explicit attributes independently of the vendor's normalized subset.
    if(original?.attributes||original?.derived?.engineeringAttributes){const attrs={...original.derived?.engineeringAttributes,...original.attributes};c.derived={...c.derived,engineeringAttributes:attrs};c.rawAttributes=liveNativeProcessAttributes(c.rawAttributes,attrs);}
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
  const published=writeNativeSourceMetadata(writeNativeSupportHosts(writeNativePortLinks(adapter,ceg),ceg),ceg);
  return {...published,components:published.components.map(compactNativeEnvelope)};
}


export function cegToUxmlXml(ceg){return [...nativeXmlChunks(prepareNativeUxmlAdapter(ceg))].join('');}
export function cegToUxmlBlob(ceg){return nativeXmlBlob(prepareNativeUxmlAdapter(ceg));}
