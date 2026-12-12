import {bendBuffers,flangePlateBuffers,reducerBuffers,valveBuffers,teeBuffers,gasketBuffers} from '../../geometry/annular-wall-kernel.js';
import {radialEquipmentWallBuffers} from '../../geometry/radial-equipment-wall.js';
import {wallGeometry} from '../../geometry/annular-fitting-geometry.js';
import {figureEightBlankBuffers} from '../../geometry/figure-eight-blank.js';
import {axialValveBody,hubFlange} from '../../geometry/dimensioned-fitting-bodies.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {circularBendWall,taperedWall} from '../../geometry/annular-fitting-geometry.js';
import {unitPipeGeometry} from '../../geometry/hollow-pipe-geometry.js';
import {componentOutsideDiameter,pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
import {tangentBendCurve} from '../../geometry/tangent-bend-curve.js';
import * as THREE from 'three';
import { toThree, SCALE as MM_TO_SCENE } from '../../geometry/pipe-geometry.js';

let fittingPolicy=normalizeRuntimeSettings();
export function configureFittingResolution(settings){fittingPolicy=normalizeRuntimeSettings(settings);}
const COLORS = {
  NavisDark: { pipe: 0xb8c4d2, flange: 0x8899aa, valve: 0x6699aa, generic: 0x9aabb8 },
  DraftLight:  { pipe: 0x2d3748, flange: 0x1a2535, valve: 0x334455, generic: 0x3d4f62 },
  DraftDark:   { pipe: 0xcbd5e1, flange: 0x94a3b8, valve: 0x64748b, generic: 0x475569 },
  Blueprint:   { pipe: 0xffffff, flange: 0xbfdbfe, valve: 0x93c5fd, generic: 0x60a5fa },
  MonochromeTechnical: { pipe: 0xf5f5f5, flange: 0xd4d4d4, valve: 0xa3a3a3, generic: 0x737373 },
  HighContrastReview:  { pipe: 0x00ff00, flange: 0xffff00, valve: 0xff00ff, generic: 0xffffff }
};

export function themeColor(theme, key) {
  return (COLORS[theme] || COLORS.NavisDark)[key];
}

function toVec3(pt) {
  if (!pt) return new THREE.Vector3(0, 0, 0);
  return toThree(pt);
}

export function minBore(bore) {
  return Math.max(bore || 25, 16); // radius = bore/2, so min radius 8 -> min bore 16
}

function mmToScene(mm) {
  return mm * MM_TO_SCENE;
}

export function setUserData(mesh, comp) {
  mesh.userData = {
    compId:  comp.id,
    pcfType: comp.type,
    bore:    comp.geometry.bore || 0,
    ep1str:  comp.geometry.ep1 ? JSON.stringify(comp.geometry.ep1) : null,
    ep2str:  comp.geometry.ep2 ? JSON.stringify(comp.geometry.ep2) : null,
    ...(comp.attributes || {}),
  };
}

function orientCylinder(mesh, from, to) {
  const dir = to.clone().sub(from).normalize();
  const yAxis = new THREE.Vector3(0, 1, 0);
  if (Math.abs(dir.dot(yAxis)) > 0.9999) {
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), dir.y < 0 ? Math.PI : 0);
  } else {
    const axis  = new THREE.Vector3().crossVectors(yAxis, dir).normalize();
    const angle = Math.acos(yAxis.dot(dir));
    mesh.quaternion.setFromAxisAngle(axis, angle);
  }
}

export function buildGenericDraft(comp, theme) {
  const s = mmToScene(50);
  const geo = new THREE.BoxGeometry(s, s, s);
  const mat = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'generic') });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(toVec3(comp.geometry.origin));
  setUserData(mesh, comp);
  return mesh;
}

export function buildRadialEquipmentDraft(comp,theme){
 const g=wallGeometry(radialEquipmentWallBuffers(comp,fittingPolicy.equipmentJointRadialSegments));if(!g)return null;
 const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:themeColor(theme,'pipe')}));mesh.position.copy(toVec3(comp.geometry.ep1));setUserData(mesh,comp);return mesh;
}

export function buildPipeDraft(comp, theme) {
  if(comp.geometry?.equipmentJoint||comp.geometry?.equipmentJoints){const trimmed=buildRadialEquipmentDraft(comp,theme);if(trimmed)return trimmed;}
  if (!comp.geometry.ep1 || !comp.geometry.ep2) return buildGenericDraft(comp, theme);

  const ep1V = toVec3(comp.geometry.ep1);
  const ep2V = toVec3(comp.geometry.ep2);
  const dir = ep2V.clone().sub(ep1V);
  const len = dir.length();

  if (len < 0.001) return null;

  const radius = mmToScene((componentOutsideDiameter(comp)??minBore(comp.geometry.bore)) / 2);
  const geo = pipeInnerRatio(comp)===null?new THREE.CylinderGeometry(radius,radius,len,16,1):unitPipeGeometry(comp,16).scale(radius,len,radius);
  const mat = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'pipe') });
  const mesh = new THREE.Mesh(geo, mat);

  mesh.position.copy(ep1V).addScaledVector(dir.normalize(), len / 2);
  orientCylinder(mesh, ep1V, ep2V);

  setUserData(mesh, comp);
  return mesh;
}

export function buildBendDraft(comp, theme) {
  if (!comp.geometry.ep1 || !comp.geometry.ep2 || !comp.geometry.cp) {
    return buildPipeDraft(comp, theme);
  }

  const ep1V = toVec3(comp.geometry.ep1);
  const ep2V = toVec3(comp.geometry.ep2);
  const cpV  = toVec3(comp.geometry.cp);

  const source=comp.metadata?.source;
  const converted=typeof source?.id==='string'&&source.id===comp.id&&source.id.includes(':auto-bend:');
  const ratio=pipeInnerRatio(comp);
  const exact=(converted||ratio!==null)?tangentBendCurve(ep1V,cpV,ep2V):null;
  const curve=exact||new THREE.QuadraticBezierCurve3(ep1V, cpV, ep2V);
  const tubeSegments = fittingPolicy.bendLongitudinalSegments;
  const radialSegments = fittingPolicy.bendRadialSegments;
  const radius = mmToScene((componentOutsideDiameter(comp)??minBore(comp.geometry.bore)) / 2);

  const geo=wallGeometry(bendBuffers(comp,fittingPolicy))||new THREE.TubeGeometry(curve, tubeSegments, radius, radialSegments, false);
  const mat = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'pipe') });
  const mesh = new THREE.Mesh(geo, mat);

  setUserData(mesh, comp);
  return mesh;
}

export function buildTeeDraft(comp, theme) {
  if (!comp.geometry.ep1 || !comp.geometry.ep2) return buildGenericDraft(comp, theme);
  const geo=wallGeometry(teeBuffers(comp,fittingPolicy));
  if(geo){const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'pipe')}));setUserData(mesh,comp);return mesh;}

  const group = new THREE.Group();
  const run = buildPipeDraft(comp, theme);
  if (run) group.add(run);

  if (comp.geometry.bp) {
    const ep1V = toVec3(comp.geometry.ep1);
    const ep2V = toVec3(comp.geometry.ep2);
    const midV = comp.geometry.cp&&[comp.geometry.cp.x,comp.geometry.cp.y,comp.geometry.cp.z].every(Number.isFinite)?toVec3(comp.geometry.cp):ep1V.clone().add(ep2V).multiplyScalar(0.5);
    const bpV = toVec3(comp.geometry.bp);
    const dir = bpV.clone().sub(midV);
    const len = dir.length();

    if (len >= 0.001) {
      const branchBore = comp.geometry.bp.bore || comp.geometry.bore;
      const radius = mmToScene((Number(comp.geometry.branchOdMm)>0?Number(comp.geometry.branchOdMm):minBore(branchBore)) / 2);
      const geo = new THREE.CylinderGeometry(radius, radius, len, 16, 1);
      const mat = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'pipe') });
      const branch = new THREE.Mesh(geo, mat);

      branch.position.copy(midV).addScaledVector(dir.normalize(), len / 2);
      orientCylinder(branch, midV, bpV);
      setUserData(branch, comp);
      group.add(branch);
    }
  }

  setUserData(group, comp);
  return group;
}

export function buildFlangeDraft(comp, theme) {
  const g=comp.geometry,bore=g.bore;
  // The shared kernel distinguishes explicit blind, annular and hub geometry.
  if(g.ep1&&g.ep2){
   const geo=wallGeometry(flangePlateBuffers(comp,fittingPolicy));
   if(geo){const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'flange')}));setUserData(mesh,comp);return mesh;}
  }
  // Prefer real PipeData dimensions when the enrichment bridge resolved them;
  // fall back to the bore-multiplier approximation otherwise.
  const realOd = Number(comp.geometry.flangeOdMm);
  const realThk = Number(comp.geometry.flangeThicknessMm);
  const OD = mmToScene(Number.isFinite(realOd) && realOd > 0 ? realOd : minBore(bore) * 1.8);
  const ID = mmToScene(minBore(bore));
  const thickness = mmToScene(
    Number.isFinite(realThk) && realThk > 0 ? realThk : minBore(bore) * 0.2
  );

  // Outer flange body
  const geo1 = new THREE.CylinderGeometry(OD / 2, OD / 2, thickness, 24);
  const mat  = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'flange') });

  const m1 = new THREE.Mesh(geo1, mat);
  const m2 = new THREE.Mesh(geo1, mat);

  // Center pipe stub to connect them
  const stubGeo = new THREE.CylinderGeometry(ID / 2, ID / 2, thickness * 2, 16);
  const mStub = new THREE.Mesh(stubGeo, mat);

  m1.position.set(0, thickness / 2, 0);
  m2.position.set(0, -thickness / 2, 0);
  mStub.position.set(0, 0, 0);

  const group = new THREE.Group();
  group.add(m1, m2, mStub);

  const origin = toVec3(comp.geometry.origin);
  group.position.copy(origin);

  // Orient flange if we have ep1/ep2
  if (comp.geometry.ep1 && comp.geometry.ep2) {
      const ep1V = toVec3(comp.geometry.ep1);
      const ep2V = toVec3(comp.geometry.ep2);
      orientCylinder(group, ep1V, ep2V);
      // reposition to origin since orientCylinder just sets quaternion
      group.position.copy(origin);
  } else if (comp.geometry.ep1) {
      group.position.copy(toVec3(comp.geometry.ep1));
  }

  setUserData(group, comp);
  group.userData.geometryWarning='FLANGE schematic body — complete bore, hub or bolt geometry unavailable';
  return group;
}

export function buildValveDraft(comp, theme) {
  const g=comp.geometry||{};
  if(g.ep1&&g.ep2&&['AXISYMMETRIC','SECTIONED','ELLIPTICAL_SECTIONED'].includes(g.valveProfile)){
   const geo=wallGeometry(valveBuffers(comp,fittingPolicy.valveRadialSegments));
   if(geo){geo.userData.geometryBasis||='explicit axisymmetric through-bore valve body profile; internal trim and actuator not modeled';const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'valve')}));setUserData(mesh,comp);return mesh;}
  }
  let origin;
  if (comp.geometry.ep1 && comp.geometry.ep2) {
    const ep1V = toVec3(comp.geometry.ep1);
    const ep2V = toVec3(comp.geometry.ep2);
    origin = ep1V.clone().add(ep2V).multiplyScalar(0.5);
  } else {
    origin = toVec3(comp.geometry.origin);
  }

  const radius = mmToScene(minBore(comp.geometry.bore) / 2);
  // Prefer the real face-to-face length when PipeData enrichment resolved it.
  const realF2f = Number(comp.geometry.faceToFaceMm);
  const length = Number.isFinite(realF2f) && realF2f > 0
    ? mmToScene(realF2f) / 2
    : radius * 3;

  const geo1 = new THREE.ConeGeometry(radius * 1.5, length, 12);
  const geo2 = new THREE.ConeGeometry(radius * 1.5, length, 12);
  geo1.rotateX(-Math.PI / 2);
  geo2.rotateX(Math.PI / 2);
  geo1.translate(0, 0, length / 2);
  geo2.translate(0, 0, -length / 2);

  const mat = new THREE.MeshStandardMaterial({ color: themeColor(theme, 'valve') });
  const mesh1 = new THREE.Mesh(geo1, mat);
  const mesh2 = new THREE.Mesh(geo2, mat);

  const group = new THREE.Group();
  group.add(mesh1, mesh2);
  group.position.copy(origin);

  if (comp.geometry.ep1 && comp.geometry.ep2) {
    const ep1V = toVec3(comp.geometry.ep1);
    const ep2V = toVec3(comp.geometry.ep2);
    orientCylinder(group, ep1V, ep2V);
    group.position.copy(origin); // reset position after rotation
  }

  setUserData(group, comp);
  group.userData.geometryWarning='VALVE schematic body — explicit physical section profile unavailable';
  return group;
}

export function buildReducerDraft(comp,theme){
 const geo=wallGeometry(reducerBuffers(comp,fittingPolicy.reducerRadialSegments));
 if(!geo){const fallback=buildGenericDraft(comp,theme);if(fallback)fallback.userData.geometryWarning='REDUCER schematic body — complete end-wall dimensions or orientation unavailable';return fallback;}
 const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'pipe')}));setUserData(mesh,comp);return mesh;
}

export function buildGasketDraft(comp,theme){const geo=wallGeometry(comp.type==='LINE_BLANK'?figureEightBlankBuffers(comp,fittingPolicy.flangeRadialSegments):gasketBuffers(comp,fittingPolicy.flangeRadialSegments));if(!geo){const g=comp.geometry||{};if(g.ep1&&g.ep2){const mesh=new THREE.Line(new THREE.BufferGeometry().setFromPoints([toThree(g.ep1),toThree(g.ep2)]),new THREE.LineBasicMaterial({color:themeColor(theme,'generic')}));setUserData(mesh,comp);mesh.userData.geometryWarning=comp.type+' physical dimensions unavailable';return mesh;}return null;}const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'flange')}));setUserData(mesh,comp);return mesh;}
