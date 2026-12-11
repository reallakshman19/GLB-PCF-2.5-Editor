/**
 * data/masterdb-contract.js
 * Master DB visible/internal schema contract for AI-4.
 */
export const MASTERDB_CONTRACT_VERSION = '1.1.0-wave0';

export const REQUIRED_VISIBLE_COLUMNS = Object.freeze(['Component', 'Size', 'Rating', 'Length', 'Weight']);

export function createMasterDbRecord(partial = {}) {
  return {
    id: partial.id || null,
    component: partial.component || '',
    subtype: partial.subtype || null,
    size: partial.size || '',
    rating: partial.rating || null,
    schedule: partial.schedule || null,
    smallSchedule: partial.smallSchedule || null,
    facing: partial.facing || null,
    materialGrade: partial.materialGrade || null,
    endType: partial.endType || null,
    length: partial.length ?? null,
    weight: partial.weight ?? null,
    angle: partial.angle ?? null,
    radiusType: partial.radiusType || null,
    centerToEnd: partial.centerToEnd ?? null,
    tangentLength: partial.tangentLength ?? null,
    runSize: partial.runSize || null,
    branchSize: partial.branchSize || null,
    runCenterToEnd: partial.runCenterToEnd ?? null,
    branchCenterToEnd: partial.branchCenterToEnd ?? null,
    odMm: partial.odMm ?? null,
    wallThicknessMm: partial.wallThicknessMm ?? null,
    branchOdMm: partial.branchOdMm ?? null,
    branchWallThicknessMm: partial.branchWallThicknessMm ?? null,
    flangeOdMm: partial.flangeOdMm ?? null,
    flangeThicknessMm: partial.flangeThicknessMm ?? null,
    flangeBoreMm: partial.flangeBoreMm ?? null,
    flangeHubBaseOdMm: partial.flangeHubBaseOdMm ?? null,
    flangeHubEndOdMm: partial.flangeHubEndOdMm ?? null,
    flangeHubLengthMm: partial.flangeHubLengthMm ?? null,
    flangeBoltCircleMm: partial.flangeBoltCircleMm ?? null,
    flangeBoltHoleMm: partial.flangeBoltHoleMm ?? null,
    flangeBoltCount: partial.flangeBoltCount ?? null,
    flangeBoltClockDeg: partial.flangeBoltClockDeg ?? null,
    valveBodyOdMm: partial.valveBodyOdMm ?? null,
    valveBoreMm: partial.valveBoreMm ?? null,
    valveEndOdMm: partial.valveEndOdMm ?? null,
    valveBodyLengthMm: partial.valveBodyLengthMm ?? null,
    valveEndLengthMm: partial.valveEndLengthMm ?? null,
    valveProfile: partial.valveProfile || '',
    faceToFaceMm: partial.faceToFaceMm ?? null,
    reducerSmallOdMm: partial.reducerSmallOdMm ?? null,
    reducerSmallWallThicknessMm: partial.reducerSmallWallThicknessMm ?? null,
    standard: partial.standard || null,
    boreType: partial.boreType || null,
    revision: partial.revision || null,
    datasetVersion: partial.datasetVersion || null,
    source: partial.source || 'user-masterdb',
    contractVersion: MASTERDB_CONTRACT_VERSION,
  };
}

export function createResolverResult({ ok = false, source = 'manual', matchKey = null, resolved = null, alternatives = [], warnings = [] } = {}) {
  return {
    ok,
    source,
    matchKey,
    resolved,
    alternatives,
    warnings,
    contractVersion: MASTERDB_CONTRACT_VERSION,
  };
}
