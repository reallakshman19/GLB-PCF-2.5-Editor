/**
 * @file formats/uxml/ceg-uxml-bridge.js
 * @description CEG ↔ UXML bridge over the vendored pipe-component-data package.
 *              Gives the editor its first save/reopen round-trip:
 *                save:  CEG → fromCeg() → AdapterGraph → toUxmlXml() → .uxml file
 *                open:  .uxml text → fromUxmlXml() → toCeg() → enrich → CEG
 *
 * The round-trip is topology-preserving (per the package loss contract), not a
 * 1:1 generic-component copy. Vendored package files are read-only downstream.
 */

import {
  toCeg,
  fromUxmlXml,
} from '../../vendor/pipe-component-data/src/index.js';
import {cegToUxmlXml,cegToUxmlBlob} from './ceg-uxml-writer.js';
import {readNativeXmlStream,readNativeXmlText} from './native-xml-stream.js';
import {readNativePortLinks,advisoryPortConfidence,retainAdvisoryPortLink} from './native-port-topology.js';
import {readNativeSupportHosts} from './native-support-hosts.js';
import {readNativeSourceMetadata} from './native-source-metadata.js';
import {canonicalizeNativeUnits,retainNativeDocumentMetadata} from './native-unit-authority.js';
import {nativeEditableAttributes} from './native-attribute-authority.js';
import {normalizeProcessAttributes} from '../../core/engineering/process-properties.js';
import {enrichCegFromCatalogue} from '../../data/catalogue/ceg-enrichment.js';
import { enrichCegWithPipeData } from '../../domains/piping/pipe-data-enrichment.js';
import { graphToGenericComponents } from '../../core/geometry/geometry-view.js';
import { derivePipingCegFromDxfDocument } from '../dxf/semantic/piping-semantic-projector.js';
import { pcfComponentsToCeg } from '../pcf/pcf-to-ceg.js';

/**
 * Serialize a CEG to UXML XML text.
 * @param {Object} ceg Canonical Edit Graph.
 * @returns {string} UXML XML (schemaVersion uxml-topology-v1).
 */
export {cegToUxmlXml,cegToUxmlBlob};

/**
 * Parse UXML XML text into a CEG plus renderer-compatible components.
 * Runs PipeData enrichment (miss → diagnostics, never fabricates dimensions).
 *
 * @param {string} text UXML XML text.
 * @param {Object} [options]
 * @param {string} [options.name]        Document name for the CEG.
 * @param {string} [options.idNamespace] Prefix applied to imported ids when
 *                                       merging into a live session.
 * @returns {{ ceg: Object, components: Array, enrichment: { enriched: number, missed: number } }}
 */
export function uxmlToCeg(text, options = {}) {
  const input=String(text||'').replace(/^\uFEFF?\s*<\?xml\b[\s\S]*?\?>\s*/i,'');
  let adapterGraph;try{adapterGraph=readNativeXmlText(input,options);}catch(e){if(!String(e.message).startsWith('Unsupported UXML'))throw e;adapterGraph=fromUxmlXml(input,{idNamespace:options.idNamespace||''});}
  return adapterToCeg(adapterGraph,options);
}
export async function uxmlBlobToCeg(blob,options={}){
  let adapter;
  try{adapter=await readNativeXmlStream(blob,options);}
  catch(e){if(!String(e.message).startsWith('Unsupported UXML'))throw e;return uxmlToCeg(await blob.text(),options);}
  return adapterToCeg(adapter,options);
}
function adapterToCeg(adapterGraph,options){
  const unitAuthority=canonicalizeNativeUnits(adapterGraph);
  const cegRaw = retainNativeDocumentMetadata(adapterGraph,toCeg(adapterGraph, { name: options.name || 'UXML Import' }),unitAuthority);
  cegRaw.topologyLinks=[];
  const seen=new Set();
  for(const c of Object.values(cegRaw.components||{})){
    if(c.derived?.engineeringOriginalType==='DERIVED-SOLID')c.type='DERIVED-SOLID';
    if(c.type==='DERIVED-SOLID'&&options.idNamespace){
      const m=c.derived?.engineeringGeometry?.solidMesh;
      if(m){const operands=m.operands.map(id=>Object.hasOwn(cegRaw.components,id)?id:Object.hasOwn(cegRaw.components,options.idNamespace+':'+id)?options.idNamespace+':'+id:id);c.derived={...c.derived,engineeringGeometry:{...c.derived.engineeringGeometry,solidMesh:{...m,operands}}};}
    }
    // Native source anchor roles are explicit even in pre-editor-extension files.
    // In particular, a tee CP must not be replaced by a derived midpoint.
    c.derived={...c.derived,sourceAnchorRolesExplicit:true};
    const attrs=c.derived?.engineeringAttributes;
    c.attributes=nativeEditableAttributes(c.attributes,c.rawAttributes,attrs);
    if(c.derived?.uxmlUnresolvedBore){delete c.attributes.BORE;delete c.attributes.BRANCH_BORE;}
    else {if(c.derived?.bore!=null)c.attributes.BORE=c.derived.bore;if(c.derived?.branchBore!=null)c.attributes.BRANCH_BORE=c.derived.branchBore;}
    if(c.type==='DERIVED-SOLID'&&c.derived?.engineeringGeometry?.solidMesh){c.attributes={...c.attributes,'BOOLEAN-OPERANDS':JSON.stringify(c.derived.engineeringGeometry.solidMesh.operands)};c.derived={...c.derived,engineeringAttributes:{...c.attributes}};}
    for(const link of Array.isArray(c.derived?.engineeringTopologyLinks)?c.derived.engineeringTopologyLinks:[]){
      if(!Array.isArray(link?.anchorIds))continue;
      const key=JSON.stringify([link.anchorIds,link.metadata]);
      if(seen.has(key))continue;seen.add(key);
      if(advisoryPortConfidence(link.metadata?.confidence)){retainAdvisoryPortLink(cegRaw,link,c.id);continue;}
      cegRaw.topologyLinks.push(link);
      if(link.anchorIds.some(id=>!Object.hasOwn(cegRaw.anchors,id)))(c.diagnostics||=[]).push('ENGINEERING_CONNECTION_UNRESOLVED');
    }
  }
  // Canonical process attributes are C/kPa/mm; source declarations remain in the document envelope.
  for(const c of Object.values(cegRaw.components||{})){const p=normalizeProcessAttributes(c.attributes,unitAuthority.sourceUnits);c.attributes=p.attributes;if(p.unresolved.length)c.derived={...c.derived,uxmlUnresolvedProcess:[...(c.derived?.uxmlUnresolvedProcess||[]),...p.unresolved]};for(const w of p.warnings)(cegRaw.uxmlDocument.issues||=[]).push(c.id+': '+w);}
  cegRaw.uxmlDocument.canonicalUnits={...cegRaw.uxmlDocument.canonicalUnits,temperature:'C',pressure:'kPa'};
  readNativePortLinks(adapterGraph,cegRaw);
  readNativeSupportHosts(adapterGraph,cegRaw);
  readNativeSourceMetadata(adapterGraph,cegRaw);
  const { ceg, enriched, missed } = options.skipCatalogueEnrichment?{ceg:cegRaw,enriched:0,missed:0}:enrichCegWithPipeData(cegRaw);
  return { ceg, components: options.deferGeometry?null:graphToGenericComponents(ceg), enrichment: { enriched, missed } };
}

/**
 * Heuristic: does this text look like a package-dialect UXML document?
 * @param {string} text
 * @returns {boolean}
 */
export async function uxmlToCegWithCatalogue(text,options,resolver){
 const config={...options,skipCatalogueEnrichment:true,deferGeometry:!!resolver};
 const raw=text instanceof Blob?await uxmlBlobToCeg(text,config):uxmlToCeg(text,config);
 if(!resolver)return raw;
 const {ceg,enriched,missed}=await enrichCegFromCatalogue(raw.ceg,resolver,{takeOwnership:true});
 return {ceg,components:graphToGenericComponents(ceg),enrichment:{enriched,missed}};
}

export function looksLikeUxml(text) {
  return /<UXML\b/i.test(String(text || ''));
}

/**
 * Export a CEG as a UXML file download (browser only).
 * Mirrors exportCegToDXF()'s download mechanics.
 *
 * @param {Object} ceg      Canonical Edit Graph.
 * @param {string} filename Download filename.
 */
export function exportCegToUXML(ceg, filename = 'scene.uxml') {
  const blob = cegToUxmlBlob(ceg);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 100);
}

export function pcfToUxmlCeg(components, name = 'PCF Import') {
  return components?.length ? pcfComponentsToCeg(components, { name }).graph : null;
}

export function exportModelToUXML({ cegGraph = null, cadDoc = null, sourceName = 'Export', sceneComponents = [] } = {}) {
  if (cegGraph) { exportCegToUXML(cegGraph, 'scene.uxml'); return { ok: true }; }
  if (cadDoc) {
    const proj = derivePipingCegFromDxfDocument(cadDoc);
    const generic = (proj.components || []).map((c) => ({
      id: c.componentId,
      type: c.componentType,
      attributes: { ...(c.properties || {}) },
      geometry: { ep1: c.properties?.start, ep2: c.properties?.end, origin: c.properties?.point || c.properties?.center },
    }));
    if (!generic.length) return { ok: false, message: 'Export UXML: no piping semantics recognized in DXF' };
    exportCegToUXML(pcfComponentsToCeg(generic, { name: sourceName }).graph, 'scene.uxml');
    return { ok: true };
  }
  if (sceneComponents?.length) {
    exportCegToUXML(pcfComponentsToCeg(sceneComponents, { name: 'Scene Export' }).graph, 'scene.uxml');
    return { ok: true };
  }
  return { ok: false, message: 'Export UXML needs a CEG, PCF, or piping DXF model first' };
}
