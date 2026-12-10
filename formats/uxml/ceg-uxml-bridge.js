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
  fromCeg,
  toCeg,
  toUxmlXml,
  fromUxmlXml,
} from '../../vendor/pipe-component-data/src/index.js';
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
  const adapterGraph = fromUxmlXml(String(text || ''), {
    idNamespace: options.idNamespace || '',
  });
  const cegRaw = toCeg(adapterGraph, { name: options.name || 'UXML Import' });
  cegRaw.topologyLinks=[];
  const seen=new Set();
  for(const c of Object.values(cegRaw.components||{})){
    if(c.derived?.engineeringOriginalType==='DERIVED-SOLID')c.type='DERIVED-SOLID';
    if(c.type==='DERIVED-SOLID'&&options.idNamespace){
      const m=c.derived?.engineeringGeometry?.solidMesh;
      if(m){const operands=m.operands.map(id=>Object.hasOwn(cegRaw.components,id)?id:Object.hasOwn(cegRaw.components,options.idNamespace+':'+id)?options.idNamespace+':'+id:id);c.derived={...c.derived,engineeringGeometry:{...c.derived.engineeringGeometry,solidMesh:{...m,operands}}};}
    }
    const attrs=c.derived?.engineeringAttributes;
    if(attrs&&typeof attrs==='object'&&!Array.isArray(attrs))c.attributes={...c.attributes,...attrs};
    if(c.type==='DERIVED-SOLID'&&c.derived?.engineeringGeometry?.solidMesh){c.attributes={...c.attributes,'BOOLEAN-OPERANDS':JSON.stringify(c.derived.engineeringGeometry.solidMesh.operands)};c.derived={...c.derived,engineeringAttributes:{...c.attributes}};}
    for(const link of Array.isArray(c.derived?.engineeringTopologyLinks)?c.derived.engineeringTopologyLinks:[]){
      if(!Array.isArray(link?.anchorIds))continue;
      const key=JSON.stringify([link.anchorIds,link.metadata]);
      if(seen.has(key))continue;seen.add(key);
      cegRaw.topologyLinks.push(link);
      if(link.anchorIds.some(id=>!Object.hasOwn(cegRaw.anchors,id)))(c.diagnostics||=[]).push('ENGINEERING_CONNECTION_UNRESOLVED');
    }
  }
  const { ceg, enriched, missed } = options.skipCatalogueEnrichment?{ceg:cegRaw,enriched:0,missed:0}:enrichCegWithPipeData(cegRaw);
  return { ceg, components: graphToGenericComponents(ceg), enrichment: { enriched, missed } };
}

/**
 * Heuristic: does this text look like a package-dialect UXML document?
 * @param {string} text
 * @returns {boolean}
 */
export async function uxmlToCegWithCatalogue(text,options,resolver){
 const raw=uxmlToCeg(text,{...options,skipCatalogueEnrichment:true});
 if(!resolver)return raw;
 const {ceg,enriched,missed}=await enrichCegFromCatalogue(raw.ceg,resolver);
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
  const xml = cegToUxmlXml(ceg);
  const blob = new Blob([xml], { type: 'application/xml' });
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
