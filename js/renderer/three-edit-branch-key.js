/** Source identity grouping, independent of DOM and Three.js. */
export function branchOf(c){return c?.attributes?.['PIPELINE-REFERENCE']||c?.layer||'Native geometry';}
