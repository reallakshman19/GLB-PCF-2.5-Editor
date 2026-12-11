# AA3 3D Edit selective port
Owner intent: live viewing/editing of the main canvas geometry without export/import.
AA3 source a8650bbe825d3fd217bab4974bcb0f0817c26158; exact keyboard/axis helpers from viewport-productivity/topology-edit-interaction-controller-runtime.js. Existing destination renderer, CAD session, geometry and route authority retained. No AA3 Load Calc/session/solver imported.
3DE-01: toolbar workspace on existing canvas, seven view presets, original model.
3DE-02: native selection, numerical deltas, grid/axis constraints, AA3 keyboard mapping, display-only ghost, apply/cancel. AA3-style six-handle axis/plane gizmo and pointer drag plane adapted to native WCS; deterministic object snap collector not yet ported. Existing CAD inspector retained.
3DE-03: native WCS rotation command for conics, lightweight polylines, WCS point/line/face/spline/mesh, shared history and worker codec. Other entity families need representation-specific work.
3DE-04: existing engineering selection, endpoint editor, route continuation, auto-bend/tee, five component insertion types, deletion and inspector/catalogue entry points reused. Direct AA3 route authoring parity not yet verified.
3DE-05: first seven native tests passed on 9660549 (CAD contract checks run 48840912565). Added 30-transaction and 10k-entity cases and three existing repository drawing browser checks; final candidate measurements pending.
Roadmap: https://docs.google.com/document/d/1KK-FnodGym0i9_9wZ1Qsx8pCRHeE_KV30wX8OncNNco/edit

## R02 continuation
R01 exact head 0f09d1226214cea0edc14f8cee3ffea584a33eb7: 9/9 native tests; 10k load 316.23 ms, one edit 21.23 ms (run 48841378973). D-drive step reported success; full logs pending. R02 adds source WCS exact feature index (six kinds), AA3-style deterministic candidate ordering and hysteresis, selectable aperture/feature/anchor and no grid override of actual snaps. Adds native INSERT without attached attributes, spatial POLYLINE, legacy meshes and construction lines to rigid rotation. Attributed INSERT and legacy 2D POLYLINE still require specific representation. New 12 roundtrips, three snap tests, three real route endpoint transactions. Existing 7 family authoring entry points retained; full fitting UI acceptance not yet demonstrated. No merge.

R02 intermediate 3556133: 22/24 native cases passed; 2 failed due to live-reference test expectation (now independent snapshots, rerun required). Snap scale 30,000 features, 78.91 ms index construction, 6.82 ms for 1,000 sparse queries, one feature visited maximum. Follow-up implements OCS-correct block move/copy after rotation and camera-scale gizmo updates. Full connected fitting UI coverage and actual final browser drag results remain pending.

R03: R02 25/25 verified. Source occurrence snap index, exact nearest/centerline and line-line/line-conic intersections, attributed occurrence and legacy planar polyline support added. Review prompts at agents/onboard-ir/PR36. R03 test evidence pending.

R03 interim ea1cd678 31/32 native, 3/3 R02 engine endpoint. Follow-up corrects native undo comparison, adds rotate→move coverage, lazy curve BVH, actual catalogue family/three-axis linked network tests, and same-run WebGL comparison. Actual final logs pending. Full conic/conic and spline intersections and all fitting UI parity remain.