# PR36 — AA3 3D Edit port work report
## 0. PR Mission Control
| Field | Value |
|---|---|
| Mission | AA3 interaction port over shared DXF/engineering authority |
| Source | Owner request and R01 roadmap |
| PR | [#36](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/36) |
| Branch | feat/aa3-3d-edit-port |
| Base | 3f52f710d32ba9e997030a404fde37b298f2e439 |
| Current HEAD | R06 tested production 37f7744a562258aa4add6dcc5fc3496b72a0a633; documentation-only successor |
| PR status | Draft, open, unmerged |
| Current stage | Stage 2 – PR created; integrated verification |
| Last completed stage | Initial production coding |
| Engineering status | Independent ASIM viewport and real endpoint edit demonstrated; full engineering verification pending |
| Exact next action | R07-01 retrieve exact runtime/reader evidence and resolve divergences |

Handover in 60 seconds: Owner reset rejects docked editor. R05 candidate implements independent tab, renderer, shared command history and staged SJSON import; ASIM source fixture pinned for actual browser test. Highest risk source topology/geometry fidelity and actual WebGL journey. Do not use R04 screenshots as R05 proof. No merge.

## 1. Mission and Engineering Intent
Live 2D/3D geometry in both workspaces; edits use source command history. Preserve native entity identity, OCS/WCS, unit and topology. Reuse AA3 keyboard helpers and adapted six-axis/plane interaction; no solver or AA3 qualification subsystem. No duplicate mutable geometry authority.

## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| 3DE-01 shared view | P0 | IMPLEMENTED | 2 | toolbar, six views and ISO |
| 3DE-02 editing interaction | P0 | IMPLEMENTED | 2 | six handles, grid/numeric/keyboard, preview; object snap parity pending |
| 3DE-03 native transforms | P0 | VALIDATED (subset) | 2 | 7/7 initial native tests; additional native representation cases pending |
| 3DE-04 engineering controls | P1 | IMPLEMENTED (entry points) | 2 | existing route/endpoint/catalogue commands; full parity pending |
| 3DE-05 integrated validation | P0 | IN_PROGRESS | 2 | R01 9/9, 10k transaction baseline; R02 exact candidate pending |

| 3DE-16 real browser captures | P0 | IMPLEMENTED | 2 | Six actual PNGs; complete journey logs pending |
| 3DE-17 docked UI | P0 | IMPLEMENTED | 2 | Actual screenshots show duplicate inspector and controls |
| 3DE-18 spatial interaction | P0 | IN_PROGRESS | 2 | Three rotation rings and conic/spline code; full spline/cycling/pointer pending |
| 3DE-19 connected component families | P0 | IN_PROGRESS | 2 | Source dimensions used; matrix and 21 cases pending |
| 3DE-20 incremental rendering | P1 | IMPLEMENTED | 2 | Three pure reconciliation tests pass, 10k browser comparison pending |

## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| DEC-001 | Design | P0 | ACCEPTED | Shared viewport, destination source ownership | yes |
| RISK-001 | Risk | P0 | INVESTIGATING | Native arbitrary-axis entity and save representation | yes |
| RISK-002 | Risk | P0 | INVESTIGATING | Connected authoring parity and topology after edits | yes |
| RISK-003 | Risk | P1 | INVESTIGATING | Local clone unavailable; rely on actual CI/browser logs | yes |
| IMP-001 | Improvement | P0 | IN_PROGRESS | Full AA3 object snap/feature picking port | yes |
| IMP-002 | Improvement | P1 | IN_PROGRESS | Route controls and catalogue replacement parity | yes |
| RISK-004 | Risk | P0 | INVESTIGATING | D-drive browser journey actual result pending | yes |

| ISS-001 | Defect | P0 | IMPLEMENTED | Browser used wrong native import path; six actual PNGs | yes |
| ISS-002 | Defect | P0 | INVESTIGATING | Duplicate controls and inspector reduce viewport | yes |
| ISS-003 | Defect | P1 | INVESTIGATING | Scroll hides header; trigger/logo styling | yes |
| RISK-007 | Risk | P0 | INVESTIGATING | Degenerate projected spatial spline intersections | yes |
| RISK-008 | Risk | P1 | INVESTIGATING | Incremental primitive identity, mutable model alias and atlas lifecycle | yes |

## 4. Evidence and next work
CAD initial tests [run 48840912565](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48840912565): seven passing focused tests. Original C4 topology falsifier and general UI lifecycle/performance falsifiers not established by that unit test run. No claim of 3DE-05 completion.
Next five: (1) verify 9 native tests and 3-file/20-switch Chromium journey; (2) AA3 object snaps, 6 feature families; (3) 12 additional rotation/roundtrip cases including 3D polyline, blocks and spline; (4) 7 component families/3 connected route scenarios; (5) 3-drawing baseline plus 10k entities, actual performance and user walkthrough.
Roadmap: https://docs.google.com/document/d/1KK-FnodGym0i9_9wZ1Qsx8pCRHeE_KV30wX8OncNNco/edit

## R02 execution update
R01 9/9 focused native tests passed, including 30 transactions and 10,000 entities: load 316.23 ms/edit 21.23 ms. Windows Chromium step success reported, full logs unavailable while running. R02 production: indexed six source features in WCS, configured aperture and release, stable AA3-style priority and hysteresis, native spatial polyline/mesh and un-attributed INSERT rotation, route endpoint intent reused by real editor. 15 native tests and three route transaction tests added; execution pending. RISK-005: attributed INSERT and 2D legacy POLYLINE require source-specific rotation; IMP-003: complete feature snapping on expanded block children and exact nearest/intersections; IMP-004: route fitting UI parity and large model browser performance still open.

R02 follow-up: tilted INSERT WCS move/copy fixed, gizmo rescaled on camera change without rebuilding geometry, model reload retains 3D mode, actual pointer drag+snap journey added. RISK-006: final browser run pending. 16 new native cases and three route cases; no full connected fitting parity claim.

R02 intermediate 3556133 native CI run 48842932056: 22/24 pass; two LINE roundtrip expected values held live source point references (mutated during command), corrected with structuredClone of pre-edit points. R02 snap scale: 10k entities, 30k features, build 78.91 ms, 1000 queries 6.82 ms, max one candidate visited in sparse fixture; not a general dense drawing or render benchmark. Native load 480.18 ms/edit 28.49 ms on this run versus R01 316.23/21.23; environment variance and baseline not controlled. Actual new HEAD rerun needed. Engineering and browser steps reported success on intermediate candidate but logs not yet confirmed, advisory CI steps can conceal failing tests.

## R03 implementation
Exact R02 native 25/25 at fdc5aff973fca5de58d2aa25e4ad49c591f57349 (48843511669). R03 extends native dynamic snaps for line/conic/spline nearest, line centerline, line-line and line-conic intersections and occurrence child features; adds source-owned ATTRIB OCS rotation and legacy planar polyline transform. Tests added; latest candidate not validated yet. IR packets prepared (not delivered/reviewed), cold Stage 1 and candidate Stage 2 separate. Connected 7-family actual UI validation and same-run WebGL comparison still outstanding. No merge.

R03 intermediate ea1cd678: 31/32 native test cases passed; compound rotate/reopen coordinate checks passed until legacy undo compared DxfToken instance prototypes with structuredClone plain objects. Changed to exact native bytes after undo and added six rotate→move→save→undo tests. Dynamic snap correctness cases passed; dense 10k/100 queries 6.53ms, max visited 301; initial build 271.32ms. Lazy split static/curve index now avoids curve build for fixed feature queries. R02 three engine endpoint transactions passed (job 150189544377). R03 source-backed linked network matrix 5 families × 3 orientations and actual same-run 10k browser comparison added; results pending. ELBOW and PIPE actual connected UI parity remain. IR files created and copied to Google Drive separately, no independent reviewer receipt. Highest risk actual compound edit and pointer/large browser behavior. No merge.


## R04 exact production checkpoint — 12 December 2026
Candidate af202f888a327eaec2885367267ec78a8295bd82; draft PR36, no merge. R03 38/38 native, 3/6 engine (terminal OD absent), both browser tests timed out. RCA: native browser upload used engineering-project DXF input which requires embedded project data, not normal PCF/DXF importer. R04 uses normal input, adds retained actual PNG and failure diagnostics, resizable dock, 4 operation controls, collapsed precision, 3 rotation rings, residual-checked conic/spline intersections, source PIPE OD/wall lookup, conditional incremental native scene publication. Native run 48917943107 exact candidate 44/44. 10k native load 428.22ms/edit 41.41ms; sparse 30k fixed features build 69.86ms, 1000 queries 7.04ms; dense 10k curve build 123.54ms, 100 queries 3.77ms. Different CI runners, not a controlled speedup. Windows job 150449578255 produced artifact 16590994851 (six actual 1100x800 PNGs, no failure JSON); actual job logs not yet retrievable while in progress, do not infer pointer/scale or engine pass. Engineering job 150449577817 logs not retrievable. Archive: https://drive.google.com/file/d/1US2Ivwk8XUnw_P1ik7ttGGR0dbTZ5bSH/view ; embedded in main concept https://docs.google.com/document/d/1KK-FnodGym0i9_9wZ1Qsx8pCRHeE_KV30wX8OncNNco/edit . Actual observed UI issues: duplicate selector and icon row (hidden label CSS overridden), two simultaneous inspectors leave ~474px of viewport on 1100px screenshot, header/views scroll out of sight, toolbar inconsistency and broken logo (verify server SVG MIME vs deployed asset). Native translation visible; rotation drag not yet independently shown. Actual engineering route source OD 114.3mm, catalogue 974 source rows with selected incomplete source record. Preserve provenance/missing data. General projected spline intersection may miss degenerate/coincident projections; external reader, 7 families × 3 orientations, candidate cycling, actual rotation and controlled browser scale pending. Incremental path only non-text uniquely identified primitives, no heatmap; check mutable render-model alias and lifecycle independently. Local Chromium available, clone unavailable due DNS. No independent reviewer assigned or review verdict.
Next five: 3DE-21 exact-head browser/engine logs and failure RCA; 3DE-22 one shared inspector and sticky compact controls, snap cycling and 9 graphical handles at 3 viewport sizes; 3DE-23 12 independent WCS cases plus 12 external-reader roundtrips; 3DE-24 seven families × 3 axes, 3 linked networks and actual insertion/replacement/undo/save; 3DE-25 same-run 10k scene, 30 frames per state, 20 switches, GPU object identity/heap. Do not add qualification gates; five critical and two general falsifiers per task, results not yet all established.


## R05 owner reset and first production batch
Owner requires independent canvas and tab; prior docked editor rejected. New first-class tab, second renderer/camera, independent selection, shared native session/route engine; source import staged SJSON adapter with source ID and branch inventory, exact adjacent source port links only, unresolved CREF/dimensions preserved. Fixture read from AA3 pinned revision, independently counted 279 source rows, 13 branches, 139 supports, 43 pipes, 22 flanges, 22 gaskets, 14 elbows, 10 olets, 5 instruments, 4 valves, 4 reducers, 3 tees. Browser journey pins hash, captures actual ASIM views and tests native preview/apply/undo, 20 tab switches. Not executed yet. Engineering rigid fitting operations, cross-reference topology, source support host inference, full catalogue authoring, source-preserving export and independent spline tests remain work. No merge. R05-01–05 active.

R05 initial production commit 8bb91366322f4a46dfdabe843218a02857ba97bf: independent top-level tab, separate SceneRenderer/camera/selection/tree/properties, shared native DXF session and engineering route engine; prior dock disconnected. Source adapter uses exact APOS/LPOS/POS/BPOS and source enriched dimensions, unresolved crossrefs warnings. Actual AA3 fixture independently inspected: 279 rows, 13 branches, 208 diagnostics, 266 nonbranch coordinate records, 43 nonzero pipes, 111 exact adjacent ordered links; enriched nodeId yields only 202 unique display IDs because support parts share IDs; raw REF-first resolves all 279 unique source IDs. Corrected importer identity priority and added seven actual-source tests before browser, including raw REF, coordinates, source diagnostics, exact explicit sequence, real engine and deterministic source ingest. Windows browser captures ASIM load, selected pipe, endpoint panel, main view, native move and undo. Tests and screenshots pending at this checkpoint. Retain limitations: actual full engineering fitting/route authoring, graphical engineering handles, source support assemblies/host bindings, CREF topology and UXML roundtrip, responsive/resizable layout, native external reader and measured browser performance are unfinished. No merge.

R05 follow-up: actual first browser artifact 16594876953 contains failure PNG and JSON. Independent canvas rendered, fixture upload never reached because worktree bytes hashed b55d4408... rather than historical e9a51723...; use git cat-file pinned blob d6fbe847772b4418305a309a8e0752000729b2f8 and independently verify Git object SHA1, report observed SHA256 instead of assuming line ending conversion. Phase BM1 ordering assertion restored. Resizable panels, independent engineering endpoint gizmo uses WCS-to-render mapping and existing route engine form, source-context catalogue, skip unchanged publications and reconcile changed engineering components; preserve raw HREF/TREF/CREF and support groups as explicit source inventory (not invented physical host constraints). 8 actual source tests, browser snapshots including catalogue and 30 frame samples. Full ASIM edit and external reader/scale still unverified. No merge.

R06 production batch: confirmed native authority mutates render publication object/array in place; independent tab now keys native refresh by revision, renderer retains previous primitive array/source revision for incremental comparisons, commit synchronously republishes current inspector, ignores deleted source records, refreshes gizmo on return. Fit selection/branch, source warning drawer, tree labels/pagination, solid/stick, 3 viewport capture. ASIM source topology: reciprocal branch HREF/TREF and CREF/HREF/HPOS exact endpoints only; derived branch ports from original head coordinates, no external stubs; 139 support occurrence records, 39 branch/tag groups and 37 physical sites, geometric host stations advisory not restraints. Endpoint draft overlay and close cleanup. Tests: 12 native cross-tab move/undo operations, real source tests, exact native publication regression, 12 independent ezdxf rotation documents (3 axes x 4 angles), 30 frames/20 switches. Runtime unverified at commit; full actual engineering edit and 7x3 catalogue matrix still incomplete. No merge.

R06 actual production 3bf1e64145de8839e8e164a2746346eec5f42a4a: 13 PNGs from run 48926620135 artifact 16594989827; no failure JSON. Verified actual detailed ASIM pipe and XYZ gizmo, branch fit, solid/stick and 800/1100/1440 snapshots, native committed Z=35 and revision 1, undo capture. Actual logs still unavailable; do not claim complete pass counts. Previous R05 runtime job 150474175650 260/260,398/398,391/391,83/83 other suites; endpoint tests 3/6, 3 family matrix failures all same size-independent SUPPORT|SHOE host pipe lookup. Correct support host catalogue selection for size-independent source row using a real available source pipe. R06 follow-up also clears old warning inventory when native document opens, summarizes global status, expands selected source branch in tree, adds actual ASIM endpoint transaction/preview/undo from imported route authority and actual browser operation, and ports 10k scale test to independent canvas. Candidate verification pending. Actual ASIM edit not yet demonstrated at this checkpoint; no merge.

## R06 observed actual browser evidence (12 Dec 2026)
Production head 37f7744a562258aa4add6dcc5fc3496b72a0a633; earlier R06 3bf1e64145de8839e8e164a2746346eec5f42a4a. Latest Windows run 48926958399 artifact 16596610304, 16 actual PNGs/no failure JSON, https://drive.google.com/file/d/1QWKwE2GkP0sthv6YpbH3lowNGGGQdEze/view. ASIM 1885 real B6 pipe endpoint Y -1165598 to -1165623 mm with X440660.219/Z3114 unchanged, status Connected endpoint updated. Native inspector Z35 revision1 after move +25, six undo capture, 10k entity viewport, 3 viewport sizes, fit pipe/branch and solid/stick. Source support 139 records/39 branch-tag groups/37 geometric sites; station candidates advisory, no physical restraints invented. Global warning overflow and stale source count corrected in latest screenshot; selected branch tree still needs scroll/reveal, short distinguishable labels. Exact source and family matrix logs, 12 external DXF rotation results and frame timings not yet retrievable; advisory CI step success is not proof. Full 5 critical +2 general falsifiers per task not established. No merge.
R07 next: (1) retrieve exact logs and repair any divergence, 12 external cases and 30 frames/view; (2) reveal selected branch, scroll, concise labels, isolate/hide, 10 selection paths/3 widths; (3) 12 actual engineering transaction and ghost journeys; (4) 7 families ×3 orientations, physical support host edit without fabricated restraints; (5) 3 source-preserving ASIM exports plus 12 external native DXF roundtrips. Prefer actual source geometry/command authority over more independent databases.