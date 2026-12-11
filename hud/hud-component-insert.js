import {physicalGeometryFields,PHYSICAL_DIMENSION_FIELDS} from '../core/engineering/physical-dimensions.js';
const incompatibleDimension=result=>result?.warnings?.some(w=>['SIZE_FALLBACK','SUBTYPE_FALLBACK','RATING_FALLBACK','BRANCH_SIZE_FALLBACK','ANGLE_FALLBACK','SCHEDULE_FALLBACK','SCHEDULE_UNSPECIFIED','ENDTYPE_FALLBACK','FACING_FALLBACK'].includes(w));
import {segmentFrame} from '../core/engineering/pipe-attachments.js';
import {applyCatalogueClassRule} from '../core/engineering/catalogue-class-rules.js';
export function getInsertDefaults(component = 'VALVE', shellApi) {
  const selected = shellApi?.getSelectedComponent?.();
  const activeRoute = shellApi?.getRouteEngine?.()?.getActiveRoute?.();
  const routeSpec = activeRoute?.spec || {},project=shellApi?.getRouteEngine?.()?.getProjectDefaults?.()||{};
  const point = activeRoute?.nodes?.length
    ? { ...activeRoute.nodes[activeRoute.nodes.length - 1] }
    : { ...(selected?.geometry?.origin || { x: 0, y: 0, z: 0 }) };

  const size = selected?.attributes?.SIZE || routeSpec.size || project.size || '';
  const rating = selected?.attributes?.RATING || routeSpec.rating || project.rating || '';
  const pipelineRef = selected?.attributes?.['PIPELINE-REFERENCE'] || routeSpec.pipelineRef || 'ROUTE-AUTHORED';

  const upper = String(component || 'VALVE').toUpperCase();
  const defaults = {
    manualFields:{},
    component: upper,
    subtype: project[upper.toLowerCase()+'Subtype'] || '',
    size,
    rating,
    angle: upper === 'ELBOW' ? (project.elbowAngle??'') : '',
    branchSize: upper === 'TEE' ? size : '',
    length: '',
    branchLength: '',
    weight: '',
    provenance: 'default',
    alternatives: [],
    pipelineRef,
    point,
    facing: upper === 'FLANGE' ? (project.flangeFacing||'') : '',
    endType: project[upper.toLowerCase()+'EndType'] || '',
    warnings: [],
  };

  
  defaults.schedule=routeSpec.schedule||project.schedule||'';defaults.pipingClass=routeSpec.pipingClass||project.pipingClass||'';defaults.insulation=routeSpec.insulation||project.insulation||'';
  defaults.facing=upper==='TEE'?(project.teeFacing||''):defaults.facing;
  defaults.eccentricFacing=upper==='REDUCER'?(project.eccentricFacing||''):'';
  const routeId=selected?.attributes?.ROUTE_ID,segmentId=selected?.attributes?.SEGMENT_ID;
  const selectedRoute=shellApi?.getRouteEngine?.()?.getRoutes?.().find(r=>r.id===routeId);
  const frame=selectedRoute&&segmentFrame(selectedRoute,segmentId);
  if(frame){defaults.routeId=routeId;defaults.segmentId=segmentId;defaults.stationMm=frame.length/2;defaults.pipeLength=frame.length;defaults.point=selected.geometry.origin;
    const spec={...selectedRoute.spec,...frame.segment.properties};defaults.size=selected.attributes.SIZE||spec.size||defaults.size;
    defaults.rating=spec.rating||selected.attributes.RATING||'';defaults.schedule=spec.schedule||'';defaults.pipingClass=spec.pipingClass||'';defaults.insulation=spec.insulation||'';}

  const classRoute=frame?selectedRoute:activeRoute,classSpec=classRoute?.spec||{};
  const rule=applyCatalogueClassRule(classSpec,defaults,{...classRoute?.specOverrides,...frame?.segment?.properties});
  Object.assign(defaults,rule.fields);defaults.warnings.push(...rule.warnings);
  // Resolve immediately against Master DB
  const query = {
    component: defaults.component,
    subtype: defaults.subtype,
    size: defaults.size,
    rating: defaults.rating,
    schedule:defaults.schedule,
    facing: upper==='TEE'?undefined:defaults.facing,
    endType: defaults.endType,
    angle: defaults.angle,
    branchSize: defaults.branchSize,
    materialGrade: defaults.materialGrade,
  };
  const result = shellApi?.getRouteEngine?.()?.getProjectDefaults&&!query.size&&upper!=='SUPPORT'?null:shellApi?.resolveComponent?.(query);
  if(result?.ok&&incompatibleDimension(result)){defaults.warnings=[...result.warnings,'Catalog dimensions incompatible; enter actual dimensions'];defaults.alternatives=result.alternatives||[];defaults.provenance='manual';}
  else if (result && result.ok && result.resolved) {
    defaults.length = result.resolved.length || '';
    defaults.weight = result.resolved.weight || '';
    if (upper === 'TEE') {
      defaults.branchLength = result.resolved.branchCenterToEnd || result.resolved.branchLength || '';
    }
    Object.assign(defaults,physicalGeometryFields(result.resolved));
    defaults.provenance = result.source || 'master-db';
    defaults.resolvedMatchKey = result.matchKey || null;
    defaults.catalogueRecordId=result.resolved.id||null;
    defaults.catalogueSource=result.resolved.source||null;
    defaults.catalogueFieldSources={...result.resolved.fieldSources};defaults.datasetVersion=result.resolved.datasetVersion||'';defaults.revision=result.resolved.revision||'';
    defaults.materialGrade=defaults.materialGrade||result.resolved.materialGrade||'';
  } else if (result) {
    defaults.warnings = [...rule.warnings,...(result.warnings || ['NO_EXACT_MATCH'])];
    defaults.alternatives = result.alternatives || [];
    defaults.provenance = 'manual';
  }

  return defaults;
}

export function applyResolverResult(insertContext = {}, result = null) {
  // A different catalog row must not inherit dimensions from the preceding
  // match. Keep genuinely manual dimensions only when explicitly manual.
  const legacyManual=!insertContext.manualFields&&String(insertContext.provenance||'').toLowerCase()==='manual',manual=insertContext.manualFields||{},prior=legacyManual?physicalGeometryFields(insertContext):physicalGeometryFields(manual);
  const keepManual=legacyManual||Object.keys(manual).length>0,retained={...insertContext};
  for(const k of [...PHYSICAL_DIMENSION_FIELDS,'odMm','flangeBoltClockDeg','valveProfile','valveSections','reducerAxis','length','branchLength','weight','centerToEnd','tangentLength','runCenterToEnd','branchCenterToEnd','datasetVersion','revision','standard','boreType','catalogueSource','catalogueRecordId','catalogueNominalNps','catalogueNominalDn','catalogueFieldSources','smallSchedule'])if(!legacyManual&&!Object.hasOwn(manual,k))delete retained[k];
  Object.assign(retained,manual);
  insertContext=retained;
  if (!result?.ok || !result?.resolved) {
    return {
      ...insertContext,
      length:insertContext.length??'',branchLength:insertContext.branchLength??'',weight:insertContext.weight??'',resolvedMatchKey:null,catalogueRecordId:null,catalogueSource:null,
      provenance: result?.source || 'manual',
      warnings: result?.warnings || ['NO_MATCH'],
      alternatives: result?.alternatives || [],
    };
  }
  if(incompatibleDimension(result))return {...insertContext,length:insertContext.provenance==='manual'?insertContext.length:'',branchLength:insertContext.provenance==='manual'?insertContext.branchLength:'',weight:insertContext.provenance==='manual'?insertContext.weight:'',provenance:'manual',resolvedMatchKey:null,warnings:[...result.warnings,'Catalog dimensions incompatible; enter actual dimensions'],alternatives:result.alternatives||[]};
  const resolved = result.resolved || {};
  return {
    ...insertContext,
    subtype: insertContext.subtype || resolved.subtype || '',
    size: insertContext.size || resolved.size || '',
    rating: insertContext.rating || resolved.rating || '',
    facing: insertContext.facing || resolved.facing || '',
    endType: insertContext.endType || resolved.endType || '',
    angle: insertContext.angle || resolved.angle || '',
    branchSize: insertContext.branchSize || resolved.branchSize || '',
    materialGrade:insertContext.materialGrade||resolved.materialGrade||'',
    radiusType: insertContext.radiusType || resolved.radiusType || '',
    centerToEnd: insertContext.centerToEnd || resolved.centerToEnd || '',
    tangentLength: insertContext.tangentLength || resolved.tangentLength || '',
    runSize: insertContext.runSize || resolved.runSize || '',
    runCenterToEnd: insertContext.runCenterToEnd || resolved.runCenterToEnd || '',
    branchCenterToEnd: insertContext.branchCenterToEnd || resolved.branchCenterToEnd || '',
    standard: insertContext.standard || resolved.standard || '',
    boreType: insertContext.boreType || resolved.boreType || '',
    revision: insertContext.revision || resolved.revision || '',
    datasetVersion: resolved.datasetVersion || '',
    catalogueSource:resolved.source||null,catalogueRecordId:resolved.id||null,catalogueNominalNps:resolved.nominalNps||null,catalogueNominalDn:resolved.size||null,catalogueFieldSources:{...resolved.fieldSources},smallSchedule:resolved.smallSchedule??null,
    length: (legacyManual&&insertContext.length!=null&&insertContext.length!==''||Object.hasOwn(manual,'length')) ? insertContext.length : (resolved.length ?? insertContext.length ?? ''),
    branchLength: (legacyManual&&insertContext.branchLength!=null&&insertContext.branchLength!==''||Object.hasOwn(manual,'branchLength')) ? insertContext.branchLength : (resolved.branchCenterToEnd ?? resolved.branchLength ?? insertContext.branchLength ?? ''),
    weight: (legacyManual&&insertContext.weight!=null&&insertContext.weight!==''||Object.hasOwn(manual,'weight')) ? insertContext.weight : (resolved.weight ?? insertContext.weight ?? ''),
    provenance: result.source || 'master-db',
    alternatives: result.alternatives || [],
    warnings: result.warnings || [],
    ...physicalGeometryFields({...resolved,...(keepManual?prior:{})}),...manual,
    resolvedMatchKey: result.matchKey || null,
  };
}

export function resolveInsertContext(insertContext = {}, shellApi, options = {}) {
  const query = {
    recordId:insertContext.selectedCatalogueRecordId||undefined,
    component: insertContext.component,
    subtype: insertContext.subtype,
    size: insertContext.size,
    rating: insertContext.rating,
    schedule:insertContext.schedule,
    facing: insertContext.component==='TEE'?undefined:insertContext.facing,
    endType: insertContext.endType,
    angle: insertContext.angle !== '' ? Number(insertContext.angle) : undefined,
    branchSize: insertContext.branchSize,
    materialGrade:insertContext.materialGrade,
  };
  const configured=shellApi?.getRouteEngine?.()?.getProjectDefaults;
  const result = configured&&!query.size&&query.component!=='SUPPORT'?null:shellApi?.resolveComponent?.(query) || null;
  const next = applyResolverResult(insertContext, result);

  if (options.preserveManual) {
    if (!insertContext.manualFields&&String(insertContext.provenance || '').toLowerCase() === 'manual') {
      next.length = insertContext.length;
      next.branchLength = insertContext.branchLength;
      next.weight = insertContext.weight;
      next.provenance = 'manual';
    }
  }

  if(insertContext.manualFields){next.manualFields=insertContext.manualFields;if(Object.keys(next.manualFields).length)next.provenance='manual';}
  return { insertContext: next, result };
}

export function buildInsertPayload(insertContext = {}, shellApi) {
  const point = insertContext.point
    || shellApi?.getRouteEngine?.()?.getActiveRoute?.()?.nodes?.slice(-1)?.[0]
    || shellApi?.getSelectedComponent?.()?.geometry?.origin
    || { x: 0, y: 0, z: 0 };

  return {
    ...physicalGeometryFields(insertContext),
    eccentricFacing:insertContext.eccentricFacing||'',branchDirection:insertContext.branchDirection||undefined,eccentricDirection:insertContext.eccentricDirection||undefined,
    component: insertContext.component || 'VALVE',
    subtype: insertContext.subtype || '',
    size: insertContext.size || '',
    rating: insertContext.rating || '',
    length: insertContext.length || '',
    branchLength: insertContext.branchLength || '',
    branchSize: insertContext.branchSize || '',
    angle: insertContext.angle || '',
    weight: insertContext.weight || '',
    angle: insertContext.angle || '',
    branchSize: insertContext.branchSize || '',
    radiusType: insertContext.radiusType || '',
    centerToEnd: insertContext.centerToEnd || '',
    tangentLength: insertContext.tangentLength || '',
    runSize: insertContext.runSize || '',
    runCenterToEnd: insertContext.runCenterToEnd || '',
    branchCenterToEnd: insertContext.branchCenterToEnd || '',
    standard: insertContext.standard || '',
    boreType: insertContext.boreType || '',
    revision: insertContext.revision || '',
    datasetVersion: insertContext.datasetVersion || '',
    matchKey:insertContext.resolvedMatchKey||'',catalogueRecordId:insertContext.catalogueRecordId||null,catalogueSource:insertContext.catalogueSource||null,catalogueNominalNps:insertContext.catalogueNominalNps||null,catalogueNominalDn:insertContext.catalogueNominalDn||null,catalogueOverrides:{...(insertContext.manualFields||{})},catalogueFieldSources:Object.fromEntries(Object.entries(insertContext.catalogueFieldSources||{}).filter(([k])=>!Object.hasOwn(insertContext.manualFields||{},k))),smallSchedule:insertContext.smallSchedule??null,
    provenance: insertContext.provenance || 'manual',
    pipelineRef: insertContext.pipelineRef || 'ROUTE-AUTHORED',
    facing: insertContext.facing || '',
    endType: insertContext.endType || '',
    point,
    routeId:insertContext.routeId,segmentId:insertContext.segmentId,stationMm:insertContext.stationMm,
    schedule:insertContext.schedule,pipingClass:insertContext.pipingClass,insulation:insertContext.insulation,materialGrade:insertContext.materialGrade,
    isonote:insertContext.isonote,supportName:insertContext.supportName,supportType:insertContext.component==='SUPPORT'?insertContext.subtype:undefined,
  };
}

export function commitInsertDraft(insertContext, shellApi) {
  const payload = buildInsertPayload(insertContext, shellApi);
  const list = shellApi?.insertRouteComponent?.(payload, { source: 'hud-insert' }) || [];
  const finish=rows=>({payload,inserted:Array.isArray(rows)?rows.at(-1)||null:null});
  return list&&typeof list.then==='function'?list.then(finish):finish(list);
}

export function editInsertionField(ctx,field,value,shellApi){
 const dimensions=new Set([...PHYSICAL_DIMENSION_FIELDS,'odMm','flangeBoltClockDeg','valveProfile','valveSections','length','branchLength','weight']);
 if(dimensions.has(field))return {...ctx,[field]:value,manualFields:{...(ctx.manualFields||{}),[field]:value},provenance:'manual',warnings:ctx.warnings||[]};
 if(['stationMm','pipingClass','insulation','isonote','supportName','eccentricFacing','branchDirection','eccentricDirection'].includes(field))return {...ctx,[field]:value};
 // Dimensions authored for a different size, subtype or catalog row must not
 // silently survive a change of engineering identity. Re-enter if applicable.
 const next={...ctx,[field]:value,selectedCatalogueRecordId:null,manualFields:{},provenance:'default'};
 return resolveInsertContext(next,shellApi).insertContext;
}
