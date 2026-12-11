import { createMasterDbRecord } from './masterdb-contract.js';

export function toFiniteNumber(value) {
  if (value == null || value === '') return null;
  const num = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : null;
}

function cleanString(value) {
  const str = String(value ?? '').trim();
  return str || '';
}

export function normalizeMasterRow(row = {}) {
  return createMasterDbRecord({
    id: row.id || crypto.randomUUID(),
    component: cleanString(row.Component || row.component).toUpperCase(),
    subtype: cleanString(row.Subtype || row.subtype).toUpperCase() || null,
    size: cleanString(row.Size || row.size),
    rating: cleanString(row.Rating || row.rating) || null,
    schedule: cleanString(row.Schedule || row.schedule) || null,
    smallSchedule: cleanString(row.SmallSchedule || row.smallSchedule) || null,
    facing: cleanString(row.Facing || row.facing).toUpperCase() || null,
    materialGrade: cleanString(row.MaterialGrade || row.materialGrade).toUpperCase() || null,
    endType: cleanString(row.EndType || row.endType).toUpperCase() || null,
    length: toFiniteNumber(row.Length ?? row.length),
    weight: toFiniteNumber(row.Weight ?? row.weight),
    angle: toFiniteNumber(row.Angle ?? row.angle),
    radiusType: cleanString(row.RadiusType || row.radiusType).toUpperCase() || null,
    centerToEnd: toFiniteNumber(row.CenterToEnd ?? row.centerToEnd),
    tangentLength: toFiniteNumber(row.TangentLength ?? row.tangentLength),
    runSize: cleanString(row.RunSize || row.runSize) || null,
    branchSize: cleanString(row.BranchSize || row.branchSize) || null,
    runCenterToEnd: toFiniteNumber(row.RunCenterToEnd ?? row.runCenterToEnd),
    branchCenterToEnd: toFiniteNumber(row.BranchCenterToEnd ?? row.branchCenterToEnd),
    odMm: toFiniteNumber(row.OdMm ?? row.odMm),
    wallThicknessMm: toFiniteNumber(row.WallThicknessMm ?? row.wallThicknessMm),
    branchOdMm: toFiniteNumber(row.BranchOdMm ?? row.branchOdMm),
    branchWallThicknessMm: toFiniteNumber(row.BranchWallThicknessMm ?? row.branchWallThicknessMm),
    flangeOdMm: toFiniteNumber(row.FlangeOdMm ?? row.flangeOdMm),
    flangeThicknessMm: toFiniteNumber(row.FlangeThicknessMm ?? row.flangeThicknessMm),
    flangeBoreMm: toFiniteNumber(row.FlangeBoreMm ?? row.flangeBoreMm),
    flangeHubBaseOdMm: toFiniteNumber(row.FlangeHubBaseOdMm ?? row.flangeHubBaseOdMm),
    flangeHubEndOdMm: toFiniteNumber(row.FlangeHubEndOdMm ?? row.flangeHubEndOdMm),
    flangeHubLengthMm: toFiniteNumber(row.FlangeHubLengthMm ?? row.flangeHubLengthMm),
    flangeBoltCircleMm: toFiniteNumber(row.FlangeBoltCircleMm ?? row.flangeBoltCircleMm),
    flangeBoltHoleMm: toFiniteNumber(row.FlangeBoltHoleMm ?? row.flangeBoltHoleMm),
    flangeBoltCount: toFiniteNumber(row.FlangeBoltCount ?? row.flangeBoltCount),
    flangeBoltClockDeg: toFiniteNumber(row.FlangeBoltClockDeg ?? row.flangeBoltClockDeg),
    valveBodyOdMm: toFiniteNumber(row.ValveBodyOdMm ?? row.valveBodyOdMm),
    valveBoreMm: toFiniteNumber(row.ValveBoreMm ?? row.valveBoreMm),
    valveEndOdMm: toFiniteNumber(row.ValveEndOdMm ?? row.valveEndOdMm),
    valveBodyLengthMm: toFiniteNumber(row.ValveBodyLengthMm ?? row.valveBodyLengthMm),
    valveEndLengthMm: toFiniteNumber(row.ValveEndLengthMm ?? row.valveEndLengthMm),
    valveProfile: String(row.ValveProfile ?? row.valveProfile ?? '').trim().toUpperCase(),
    faceToFaceMm: toFiniteNumber(row.FaceToFaceMm ?? row.faceToFaceMm),
    reducerSmallOdMm: toFiniteNumber(row.ReducerSmallOdMm ?? row.reducerSmallOdMm),
    reducerSmallWallThicknessMm: toFiniteNumber(row.ReducerSmallWallThicknessMm ?? row.reducerSmallWallThicknessMm),
    standard: cleanString(row.Standard || row.standard).toUpperCase() || null,
    boreType: cleanString(row.BoreType || row.boreType).toUpperCase() || null,
    revision: cleanString(row.Revision || row.revision) || null,
    datasetVersion: cleanString(row.DatasetVersion || row.datasetVersion) || null,
    source: row.Source || row.source || 'user-masterdb',
  });
}

export function toVisibleRow(record = {}) {
  return {
    id: record.id || '',
    Component: record.component || '',
    Subtype: record.subtype || '',
    Size: record.size || '',
    Rating: record.rating || '',
    Schedule: record.schedule || '',
    SmallSchedule: record.smallSchedule || '',
    EndType: record.endType || '',
    Facing: record.facing || '',
    MaterialGrade: record.materialGrade || '',
    Angle: record.angle ?? '',
    RadiusType: record.radiusType || '',
    CenterToEnd: record.centerToEnd ?? '',
    TangentLength: record.tangentLength ?? '',
    RunSize: record.runSize || '',
    BranchSize: record.branchSize || '',
    RunCenterToEnd: record.runCenterToEnd ?? '',
    BranchCenterToEnd: record.branchCenterToEnd ?? '',
    OdMm: record.odMm ?? '',
    WallThicknessMm: record.wallThicknessMm ?? '',
    BranchOdMm: record.branchOdMm ?? '',
    BranchWallThicknessMm: record.branchWallThicknessMm ?? '',
    FlangeOdMm: record.flangeOdMm ?? '',
    FlangeThicknessMm: record.flangeThicknessMm ?? '',
    FlangeBoreMm: record.flangeBoreMm ?? '',
    FlangeHubBaseOdMm: record.flangeHubBaseOdMm ?? '',
    FlangeHubEndOdMm: record.flangeHubEndOdMm ?? '',
    FlangeHubLengthMm: record.flangeHubLengthMm ?? '',
    FlangeBoltCircleMm: record.flangeBoltCircleMm ?? '',
    FlangeBoltHoleMm: record.flangeBoltHoleMm ?? '',
    FlangeBoltCount: record.flangeBoltCount ?? '',
    FlangeBoltClockDeg: record.flangeBoltClockDeg ?? '',
    ValveBodyOdMm: record.valveBodyOdMm ?? '',
    ValveBoreMm: record.valveBoreMm ?? '',
    ValveEndOdMm: record.valveEndOdMm ?? '',
    ValveBodyLengthMm: record.valveBodyLengthMm ?? '',
    ValveEndLengthMm: record.valveEndLengthMm ?? '',
    ValveProfile: record.valveProfile ?? '',
    FaceToFaceMm: record.faceToFaceMm ?? '',
    ReducerSmallOdMm: record.reducerSmallOdMm ?? '',
    ReducerSmallWallThicknessMm: record.reducerSmallWallThicknessMm ?? '',
    Standard: record.standard || '',
    BoreType: record.boreType || '',
    Revision: record.revision || '',
    DatasetVersion: record.datasetVersion || '',
    Source: record.source || '',
    Length: record.length ?? '',
    Weight: record.weight ?? '',
  };
}

export function normalizeQuery(query = {}) {
  return {
    component: cleanString(query.component).toUpperCase(),
    subtype: cleanString(query.subtype).toUpperCase() || null,
    size: cleanString(query.size),
    rating: cleanString(query.rating) || null,
    schedule: cleanString(query.schedule) || null,
    smallSchedule: cleanString(query.smallSchedule) || null,
    endType: cleanString(query.endType).toUpperCase() || null,
    facing: cleanString(query.facing).toUpperCase() || null,
    materialGrade: cleanString(query.materialGrade).toUpperCase() || null,
    angle: toFiniteNumber(query.angle),
    branchSize: cleanString(query.branchSize) || null,
  };
}

export function buildMatchKey(record = {}) {
  return [
    record.component,
    record.subtype || '',
    record.rating || '',
    record.size || '',
    record.endType || '',
    record.facing || '',
    record.angle ?? '',
    record.branchSize || '',
    record.schedule || '',
    ...(record.smallSchedule?['SMALL-SCHEDULE:'+record.smallSchedule]:[]),
    ...(record.materialGrade?['GRADE:'+String(record.materialGrade).trim().toUpperCase()]:[]),
    record.id || '',
    record.datasetVersion || ''
  ].join('|');
}
