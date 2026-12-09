import {PCF_TYPE_ALIASES} from '../formats/pcf/engineering-port-links.js';
import {physicalGeometryFields} from './engineering/physical-dimensions.js';

/**
 * core/component-model.js
 * Defines the GenericComponent shape shared by all domain plugins.
 * Every domain's parse() function must return GenericComponent[].
 *
 * @typedef {Object} GenericComponent
 * @property {string}  id
 * @property {string}  type      - domain-specific: 'PIPE'|'WALL'|'CHAIR'…
 * @property {string}  label     - human display name
 * @property {ComponentGeometry} geometry
 * @property {Record<string,string>} attributes  - all domain key-values
 * @property {ComponentMetadata}    metadata
 */

/**
 * @typedef {Object} ComponentGeometry
 * @property {{x:number,y:number,z:number}}       origin  - primary position (mm)
 * @property {{x:number,y:number,z:number}|null}  ep1
 * @property {{x:number,y:number,z:number}|null}  ep2
 * @property {{x:number,y:number,z:number}|null}  cp      - arc centre / room corner
 * @property {{x:number,y:number,z:number,bore:number}|null} bp  - branch point
 * @property {{w:number,h:number,d:number}|null}  size    - bounding box hint
 * @property {number|null}                         bore    - pipe bore OR door width
 */

/**
 * @typedef {Object} ComponentMetadata
 * @property {Record<string,string>} source     - raw parsed key-values
 * @property {string|null}  squareText
 * @property {{x,y,z}|null} squarePos
 * @property {string|null}  circleText
 * @property {{x,y,z}|null} circleCoord
 * @property {string[]}     warnings
 */

/**
 * Maps a normalised PCF component (from normalizePcfModel) → GenericComponent.
 * @param {object} comp - output of normalizeBlock()
 * @returns {GenericComponent}
 */
export function toGenericComponent(comp) {
  const warnings=[...(comp.warnings||[])],attributes={...(comp.attributes||{})};
  function extension(key){
    if(!attributes[key])return {};
    try{const value=JSON.parse(attributes[key]);if(!value||typeof value!=='object'||Array.isArray(value))throw Error('not an object');return value;}
    catch{warnings.push(key+' is invalid; original source retained');return {};}
  }
  // Typed attributes can restore authored values when their native text agrees.
  // A changed native field is not silently overwritten by an old extension.
  for(const [key,value] of Object.entries(extension('ENGINEERING-ATTRIBUTES'))){
    if(['__proto__','constructor','prototype'].includes(key))continue;
    if(!Object.hasOwn(attributes,key)||String(attributes[key])===String(value))Object.defineProperty(attributes,key,{value,writable:true,enumerable:true,configurable:true});
  }
  const dimensions=physicalGeometryFields(extension('ENGINEERING-GEOMETRY'));
  const original=attributes['ENGINEERING-COMPONENT-TYPE'],type=PCF_TYPE_ALIASES[original]===comp.type?original:comp.type;
  let engineeringPortLinks=[];try{if(attributes['ENGINEERING-PORT-LINKS']){engineeringPortLinks=JSON.parse(attributes['ENGINEERING-PORT-LINKS']);if(!Array.isArray(engineeringPortLinks))throw Error('invalid');}}catch{warnings.push('Invalid engineering port links; native coordinates retained');engineeringPortLinks=[];}
  return {
    id:    comp.id,
    type,
    label: `${comp.type} ${comp.id}`,
    geometry: {
      origin: comp.coOrds || comp.ep1 || comp.cp || comp.ep2 || comp.squarePos || null,
      ep1:    comp.ep1    || null,
      ep2:    comp.ep2    || null,
      cp:     comp.cp     || null,
      bp:     comp.bp     || null,
      bore:   comp.bore   || null,
      outletBore: comp.ep2?.bore || null,
      branchBore: comp.bp?.bore || null,
      ...dimensions,
      size:   null,
    },
    attributes,
    metadata: {
      source:      comp.raw        || {},
      squareText:  comp.squareText  || null,
      squarePos:   comp.squarePos   || null,
      circleText:  comp.circleText  || null,
      circleCoord: comp.circleCoord || null,
      warnings,engineeringPortLinks,
    },
  };
}

/**
 * Creates a minimal GenericComponent from raw key-value data (e.g. from GLB userData).
 * @param {Record<string,any>} userData - Three.js mesh.userData
 * @returns {GenericComponent}
 */
export function componentFromUserData(userData) {
  const u = userData || {};
  return {
    id:    u.pcfId   || u.compId || '',
    type:  u.pcfType || 'UNKNOWN',
    label: `${u.pcfType || 'UNKNOWN'} ${u.pcfId || ''}`,
    geometry: {
      origin: { x: 0, y: 0, z: 0 },
      ep1:    null,
      ep2:    null,
      cp:     null,
      bp:     null,
      bore:   u.bore != null ? Number(u.bore) : null,
      size:   null,
    },
    attributes: Object.fromEntries(
      Object.entries(u)
        .filter(([k]) => !['pcfId', 'compId', 'pcfType', 'bore', 'refNo'].includes(k))
        .map(([k, v]) => [k, String(v)])
    ),
    metadata: {
      source:      u,
      squareText:  null,
      squarePos:   null,
      circleText:  null,
      circleCoord: null,
      warnings:    [],
    },
  };
}
