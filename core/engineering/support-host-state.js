// Explicit edit authority is separate from geometric proximity hints.
// Legacy records without this marker retain their original semantics.
export const SUPPORT_HOST_STATUS='ENGINEERING-SUPPORT-HOST-STATUS';
export const inactiveSupportHost=status=>status==='DETACHED'||status==='UNRESOLVED';
export function supportHostStatus(record,geometry){
 return record.anchor&&geometry.axis?'HOSTED':'UNRESOLVED';
}
