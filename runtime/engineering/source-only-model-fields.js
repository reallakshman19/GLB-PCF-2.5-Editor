// Source envelopes are immutable UI/I/O provenance, not geometry authority.
// All editable values, source occurrence IDs and constraints stay on routes,
// components and connections. Do not repeatedly clone original source graphs.
export const sourceOnlyModelField=k=>k==='reference'||k==='uxmlSource';
export function engineeringAuthorityModel(model){return Object.fromEntries(Object.entries(model).filter(([k])=>!sourceOnlyModelField(k)));}
