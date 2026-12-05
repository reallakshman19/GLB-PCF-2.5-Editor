# R01 native CAD metrics — handover (2026-12-05)
Baseline: 5ff6514e75a37b999b19eaa2970e19dee183eb9a. First delivery: rational spline metrics, spatial polylines, ellipse metrics, native units, existing Inspector/export/AREA/DIST/macro callers. No runtime approval or qualification infrastructure.

## Critical producer follow-ups (not routine delegation)
- C2 Exact affine transforms: extend affine3d.js with inverse and planar decomposition. Use transformed conic basis eigen/SVD to retain CIRCLE/ARC under similarities or convert to ELLIPSE; integrate transform-commands.js, mirror-command.js, ChangeSet and structural writer; handle reflection, OCS, arc parameters, bulged polylines. Test SCALE/MIRROR/undo/reopen.
- C3 Shared occurrence traversal: consolidate dxf-block-renderer.js and native-selection-geometry.js; maintain base points, MINSERT, effective layer, instance path, source IDs. Integrate exporter, ExplodeCommand and spatial index. Test nested rotation/scale/reflection and count semantics.
- C4 Curve bounds/intersections/tessellation/trim: extend native-curves.js, cad-intersections.js and current spatial and edit consumers. General contour topology/Boolean and section properties follow. No new parallel geometry engine.
- C5 Save and runtime: fix dirty checkpoint/download failure in cad-document-session.js; migrate existing production caller interfaces to DocumentAuthority and DocumentSessionClient; reuse direct/worker transports, implement command reconstruction. Keep direct fallback.

## Parked agent work
| ID | Instruction and existing source | Verification |
|---|---|---|
| P01 | Extend cad-inspector-adapter.js and cad-property-exporter.js with unit labels, selectable precision, estimate and area labels; maintain editable source numeric values. Use nativeMeasurementUnits. | Existing property-sheet and extended inspector tests; CSV and JSON. |
| P02 | Audit dxf-units.js consumers in semantic projector, annotation dimension labels, HUD and macro creation messages. Reuse measurement units without modifying source coordinates or silently changing piping engineering conversion. | mm, inch, m, unitless; reopen. |
| P03 | After C4, improve dxf-geometry-sampler.js and entity-bounds.js using shared native curve methods. Avoid unrelated renderer and piping changes. | A05/A07/A08, zoom, selection. |
| P04 | After C3, add effective style, occurrence columns, XLSX and user-defined columns to existing property exporter. Escape spreadsheet formula injection without changing JSON values. | Real nested-block property schedule, spreadsheet opens. |
| P05 | Run actual industrial DXF in Comments/dxf-1 and existing 359 steel profiles. Add independent numerical comparisons. Use D:\\ for Windows browser tests. | Existing A12/roundtrip/macro/property tests. |
| P06 | After R02 core codecs, add ATTDEF, RAY/XLINE and annotations one vertical slice at a time: codec, renderer, selection, properties, writer and relevant commands. | Actual fixture open/select/save/reopen. |

## Notes
Low-level legacy metric names areaMm2/perimeterMm hold native values; documentMeasurement adapts to physical mm at UI/macro boundaries. Unitless input has null physical-mm values, native output remains available. Spline adaptive sampling reuses rational evaluator; invalid bases retain labelled fallback polygon estimates. Partial ellipse area is zero; mesh/polyface is not a polyline chain. Simple hatch loop containment improved; general curved/overlapping topology remains C4/R03. No claim of full arbitrary curve topology, occurrence handling or CAD interoperability.

Read existing tests and extend real production callers; avoid parallel engines, decorative prototypes and runtime restrictions. Record actual execution results. Do not merge without owner instruction.
