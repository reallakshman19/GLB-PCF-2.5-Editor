# PR 29 engineering work report — G01 continuation

## 0. PR Mission Control

| Field | Current |
|---|---|
| Mission | Complete the R02 canonical engineering kernel, without regressing existing CAD |
| Source | Owner R02 plan (SHA-256 8af38227b49fbe663697e40fa93f63167d86a837627be5bcf93f8c3f95fe2c8a) |
| PR | #29, draft |
| Branch | work/engineering-e00-e04-runtime |
| Base | da3d65508b654a30d6d787ca9f219bb78349c164 |
| Reviewed HEAD | 0589b690d424ca690bc87525f3d89f3e229a8997 |
| Current stage | G04 Stage 16B — compact editable GLB metadata via existing file I/O pool |
| Last completed stage | G03 Stage 15B, 248/248 runtime, 59/59 renderer, all four workflows, Windows passed |
| Engineering | Stage 15A delta capture/clearance; Stage 15B simple polygon prism, native export and separate area bases; general self-intersection and multi-material arbitrary unions remain |
| Validation | Stage 16A actual 253/253 runtime and 59/59 renderer; Windows pending at inspection; Stage 16B five integrated tests added, CI pending |
| Current blocker | None; local repository network unavailable, use existing GitHub CI |
| Exact next action | Reconcile Stage 16B CI; worker-native contact delta ownership and remaining native I/O streaming |

### Handover in 60 seconds
Stage 15B exact head 307/307 runtime/renderer, Windows and all four workflows passed. Stage 16A authored hole rings, shared vendor Earcut triangulation, explicit nonincident self-crossing detection in material and convex kernels. Integrated CI pending. Remaining: incident-face folds, heterogeneous arbitrary unions, full canonical deltas, bounded native I/O. No merge.

## 1. Mission and engineering intent
Preserve physical connectivity and deterministic transactions while eliminating unnecessary work during local edits at large model scale. Reuse current authority, command kernels, dependency hints and history contract; retain legacy input compatibility until callers are reconciled. Do not invent engineering dimensions, add operational gates, or change CI requirements. No merge authorization.

## 2. Mission status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| G01-A/B fixed-order mutation path | P0 | IN_PROGRESS | 6 | Stage 3 verified; Stage 6 persistent append dependency indexes, CI pending |
| G01-C/D command parity | P0 | IN_PROGRESS | 8 | Atomic macro support and ordered async sessions, legacy synchronous API remains |
| G01-E history/hydration | P0 | IN_PROGRESS | 5 | Worker-private compact history implemented, CI pending; public UI history remains legacy |
| G01-F byte-aware scheduling | P0 | IN_PROGRESS | 7 | Authority transport estimated-byte backpressure implemented; other worker services remain |
| G02-A/B | P0 | VALIDATED | 9 | 255/255, all workflows, actual Windows |
| G02-C/D | P0 | VALIDATED | 10 | 259/259, all workflows, actual Windows |
| G02-E/F | P0 | VALIDATED | 11B | 265/265 and all four workflows |
| G03-A/B/C | P0 | IN_PROGRESS | 12B | Heterogeneous support, detailed physical inventory, contents fraction and fitting lateral area; CI pending |
| G03-E explicit contact topology | P0 | VALIDATED | 13C | Five runtime falsifiers and renderer capture passed |
| G03-D authored oblique command/projection | P0 | VALIDATED | 13C | 5 integrated regressions passed; 288/288 runtime and renderer, Windows |
| G03-D cross-shell topology | P0 | VALIDATED | 14 | Actual CF01–02 passed; single-shell self-intersection and arbitrary supports remain |
| G03-E incremental contact pairs and delta mesh transfer | P0 | VALIDATED | 15A | Actual Windows repeated scan zero mesh bytes, 301/301 runtime/renderer; O(N) signature and topology scan remains |
| G03-D simple polygon supports and area basis | P0 | VALIDATED | 15B | 307/307 integrated, Windows passed |
| G03-D perforated support and nonincident crossings | P0 | VALIDATED | 16A | Five actual integrated tests and all 312 runtime/renderer passed; Windows pending |
| G04 compact editable GLB I/O | P0 | IMPLEMENTED | 16B | Actual worker regressions added; CI pending |
| G03-D/E remaining and G04–G05 | P0/P1 | NOT_STARTED | 13A | General physical junctions, area basis, incremental solid-contact analysis, bounded I/O and render ownership |

## 3. Engineering item register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | VALIDATED | Routine fixed-topology edits rebuild route maps and scan links/fittings | Yes |
| IMP-001 | Improvement | P0 | VALIDATED | Share fixed-position change metadata across history and normalized index | Yes |
| IMP-002 | Improvement | P0 | VALIDATED | Reuse exact committed history delta in worker receipt | Yes |
| RISK-001 | Risk | P0 | INVESTIGATING | Incorrect fast path may hide removed endpoints or lose replay order | Yes |
| DEBT-001 | Debt | P0 | ACCEPTED | Immutable array copies and legacy synchronous command families remain | Yes |
| QST-001 | Question | P0 | INVESTIGATING | Full persistent record-native representation versus ordered compatibility projection | Yes |
| ISS-002 | Defect | P0 | IMPLEMENTED | Solid contact classification used coincident same-route ports rather than explicit node/link identity | Yes |
| ISS-003 | Defect | P1 | INVESTIGATING | External area mixes fitting lateral and support exposed surfaces | Yes |
| IMP-003 | Improvement | P0 | ACCEPTED | General junction geometry and common physical solid basis | Yes |
| IMP-004 | Improvement | P0 | ACCEPTED | Persistent incremental solid-contact index and pair invalidation; pipe-pipe physical overlap coverage | Yes |
| QST-002 | Question | P0 | INVESTIGATING | Repeated property substitution/template density and fill ownership | Yes |

### ISS-001 / IMP-001 / IMP-002
Stage 1 source evidence: editor/reconcile-topology.js constructs old/next maps for every changed route array; editor/route-history-delta.js scans same-order collections and replays via filter/splice; editor/normalized-model-store.js rebuilds positions for each changed array; live-authority-worker.js computes publication from the same before/after states after recording history. Chosen strategy: trusted immutable fixed-position replacement receipts created by production mutators, reuse only when exact predecessor matches, fall back for arbitrary topology changes. Alternative full map rewrite rejected for this increment because existing ordered route APIs and durable format depend on arrays. Validate fixed edits, real deletion, arbitrary reorder, unrelated reference identity, exact worker receipt and legacy recovery. No performance speedup claimed before measurement.


## 4. G01 Stage 2 — fixed-position mutation increment
Changed production files: editor/fixed-collection-change.js, route-history-delta.js, published-model-delta.js, normalized-model-store.js, editor-state-store.js, scoped-route-command.js, reconcile-topology.js, runtime/engineering/live-authority-worker.js. Existing runtime test file receives four production-function regressions. Exact predecessor weak hints are created only by fixed-position replacement; general reorder/delete paths remain unchanged. Worker-owned route merge consumes indexed position, normalized store reuses position map, publication reuses committed history delta, fixed-order replay keeps unrelated record references. Fixed-topology node edits avoid unnecessary full endpoint scans; actual topology changes fall through to existing exact reconciliation.

Status: IMPLEMENTED, CI pending. No runtime default, operational gate or mock added. Remaining: route/node/segment persistent record-native ownership, network index migration, synchronous command families, byte-aware scheduler and measured end-to-end performance. No claim of completion of G01.


## 5. G01 Stage 3 — incremental network scope
Stage 2 exact candidate 2ae43120c224c1c80fcb639172ee02063378495e: runtime 174/174, renderer 54/54, actual Windows step 5 success, independent DXF consumer success and all four workflows passed. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48085310465/job/147544078712), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48085310465/job/147544079110).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-002 | Defect | P0 | IMPLEMENTED | Network capture/merge repeated model-wide route and component scans |
| IMP-003 | Improvement | P0 | IMPLEMENTED | Shared occurrence-position indexes and revision-aware reverse memberships |
| IMP-004 | Improvement | P0 | IMPLEMENTED | Skip copying unchanged segment collection on geometry-only edits |
| RISK-002 | Risk | P0 | IN_PROGRESS | Membership/old revision parity, stale inserted component, branch alias and local propagation |
Changes: indexed network capture/merge and specification assignments, deduplicated scope in original collection order, local port graph connection input, exact protection membership, unchanged positions/buckets shared across fixed record edits, changed memberships copy only affected buckets plus map directory. Existing arbitrary reorder/add/delete uses full rebuild. No new persistent duplicate record authority. Four new production falsifiers. No new operational gate/default. Current limitation: arrays still copied when changed, connection transport still sends full list, topology-changing edits still rebuild indexes; performance not yet measured. Stage 3 CI pending.


## 6. G01 Stage 4 — scoped commands and worker transport
Stage 3 exact candidate 1c64c464c6d7799a0250099150fd24e003837f73: 178/178 runtime, 54/54 renderer, independent DXF passed, other three workflows passed; Windows actual step in progress when checked. [Runtime evidence](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48087706215/job/147552621446).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-003 | Defect | P0 | IMPLEMENTED | Pure network preparation transfers full unchanged connection collection |
| ISS-004 | Defect | P0 | IMPLEMENTED | Async scoped command rejected implicit active-route edit or creation without explicit route ID |
| IMP-005 | Improvement | P1 | IMPLEMENTED | Scope guide/component mutations and macro lookup; preserve unchanged guide references |
| RISK-003 | Risk | P0 | IN_PROGRESS | Worker connection roundtrip and implicit route history parity |
Actual network preparation transport now sends local links for connected edits and restores original unchanged connection array on return; graph-changing operations retain full graph. Guide create/move/delete scoped by ID and order; fixed auxiliary receipt avoids whole collection indexing. Asynchronous route creation/edit accepts same implicit identity semantics as legacy calls; explicit mismatched route IDs still use existing unsupported transaction handling. Actual Node worker tests cover connection message scope, graph-changing unlink, guide identity, implicit route creation and history. No mock, default or new operational gate. Remaining complete single authority, persistent record-native array removal, byte-budgeted large history and global graph-changing I/O, large-project benchmark. No merge.


## 7. G01 Stage 5 — persistent reversible history ownership
Stage 4 candidate 34f1f610cc2de56eb5094dccd2db94555642cef1: 182/182 engineering, 54/54 renderer, independent DXF passed, four workflows and actual Windows step success. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48088333715/job/147554817614), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48088333715/job/147554816554).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-005 | Defect | P0 | IMPLEMENTED | Worker hydration expands compact history to many full route versions |
| IMP-006 | Improvement | P0 | IMPLEMENTED | Worker owns reversible local records and identity-scoped topology splices |
| RISK-004 | Risk | P0 | IN_PROGRESS | Exact mixed history and live sync/replay, unknown field presence |
The worker now retains compact local/append history and worker-private reversible general route deltas, using existing immutable record conventions. Exact fields and positional/splice edits preserve arbitrary extensions; no general JSON-equality substitution. Only the selected history record is expanded for replay. Worker receipt uses transient uncompressed commit delta, not the retained history encoding. Public UI/project and IndexedDB recovery format remain unchanged; direct legacy recovery still expands on request. Four new tests exercise 50k-node repeated history, local topology splice, hydration and actual authority sync/replay. No new operational gate, default or mock. Full record-native mutable store and public UI history optimization remain; no memory/time improvement claimed until measurement.


## 8. G01 Stage 6 — persistent append dependency ownership
Stage 5 candidate deb19e22a27ad87244dcfd80707ab0f471dd4d08: 186/186 engineering, 54/54 renderer, independent DXF passed, other three workflows passed, Windows step pending at inspection. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48089895936/job/147560361103).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-006 | Defect | P0 | IMPLEMENTED | Simple append rebuilt all route node/segment/incidence/corner maps |
| IMP-007 | Improvement | P0 | IMPLEMENTED | Persistent shared base lookup with binary merged append runs |
| IMP-008 | Improvement | P0 | IMPLEMENTED | Trusted append receipt constructed by actual append, consumed in publication and projections |
| RISK-005 | Risk | P0 | IN_PROGRESS | Old revision and branch/corner parity, deletion fallback |
No duplicate record store. Persistent read indexes share original base and immutable update layers; ordinary append updates only node/segment/incident/corner keys and reuses attachment indices. Full rebuild remains for arbitrary topology edits, absent predecessor or external imports. Existing route arrays and project serialization remain unchanged; no claim of full record-native ownership or measured speedup. Three new production falsifiers cover 10k segments/64 edits, actual append receipt/geometry/metrics, deletion/reorder. No new operational gate/default or mock.


## 9. G01 Stage 7 — bounded history and sync transport
Stage 6 exact candidate 6356d64d67a443a24d47806cfc35749a93d17ff5: 189/189 engineering, 54/54 renderer, independent DXF and actual Windows browser success, all four workflows passed. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48090536622/job/147562642291), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48090536622/job/147562643106).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-007 | Defect | P0 | IMPLEMENTED | Large history and compatibility sync bypass bounded hydration messages |
| IMP-009 | Improvement | P0 | IMPLEMENTED | Fragment history and sync arrays, including deleted-route records and audit payloads |
| IMP-010 | Improvement | P0 | IMPLEMENTED | Configurable estimated-byte message and in-flight budgets using existing Runtime settings UI |
| RISK-006 | Risk | P0 | IN_PROGRESS | Exact fragment assembly, replay, oversized data and atomic staged sync |
The existing FIFO acknowledgement mechanism is reused for initial hydration and staged compatibility synchronization. No partial sync changes the worker store until the complete envelope is acknowledged and the operation is submitted. Record arrays split at the configured record/estimated byte budgets; indivisible objects and opaque cloneable values may exceed the estimate and travel alone. Estimates are not wire-size or heap measurements; full response/operation transport and other worker services are not yet covered. Four new tests exercise deleted-route history, sparse arrays/undefined, byte flow, and actual worker sync/replay. Runtime settings definitions are rendered by existing dynamic settings form. No new application action gate, no mock. Stage 7 CI pending. 


## 10. G01 Stage 8 — atomic macro authority
Stage 7 candidate 4ea6262cb9d2c2456f216817a4c8725f8387322b: 193/193 engineering, 54/54 renderer, independent DXF and actual Windows success. Actual 500k model hydration 781.4 ms, 130 acknowledged batches, estimated peak 2,578,012 bytes, zero oversize; compact render p95 153.6 ms still outstanding. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48093349415/job/147572686560), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48093349415/job/147572687422).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-008 | Defect | P0 | IMPLEMENTED | Legacy SUPPORT_ATTACH separately committed split and support; no explicit node binding |
| ISS-009 | Defect | P0 | IMPLEMENTED | Concurrent direct async macros could race session state; canceled promise could report success |
| IMP-011 | Improvement | P1 | IMPLEMENTED | Shared atomic support handler, scoped capture, worker receipt lookup and session ordering |
| RISK-007 | Risk | P0 | IN_PROGRESS | Actual worker undo/redo, legacy metadata and cancellation parity |
New compound command uses existing split and component normalization kernels, retains legacy inline support fields and adds explicit support port. Existing named support occurrences are preserved; conflicting new placement receives unique ID and warning. No new dimensional defaults. Existing floating support missing-segment behavior unchanged. Async macro sessions serialized at public boundary; promise cancellation cannot be reported as committed. Existing sync APIs retained for benchmark and legacy consumers, not claimed retired. Four new tests actual worker and legacy, including actual worker cancellation. Remaining: arbitrary record-native storage, global worker byte policy, full response transport, UI compatibility consumers. Stage 8 CI pending.

### Stage 8 validation correction
Candidate 1b35978a195a9cb76c4fff403bbb8089593e486b: runtime 196/197, one failure at tests/engineering-g01-authority-macro.smoke.mjs:46. All three ordered route geometries, script completion, atomic support, duplicate preservation, and canceled transaction assertions passed. The failing assertion expected LINE to set ctx.activeRouteId, which is the independent explicit USE_ROUTE override; existing updateRouteMacroContext sets lastPoint and lastEntities, and CURRENT_ROUTE resolves explicit override or actual editor selection. Corrected assertion independently checks both actual editor active identity and public CURRENT_ROUTE; geometry, counts and session assertions retained. No production semantics changed or regression test disabled. [Failure evidence](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48094286380/job/147576074957). Latest CI pending.

## 11. G02 Stage 9 — physical branch translation and fitting replacement
Stage 8 exact candidate 3c2c17cebb686a94f37407c83b121849248e8a9d: 197/197 engineering, 54/54 renderer, actual Windows and independent DXF success, all four workflows passed. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48094525453/job/147576903138), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48094525453/job/147576903564).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| IMP-012 | Improvement | P0 | IMPLEMENTED | Move one connected branch using explicit pipe and fitting graph |
| IMP-013 | Improvement | P0 | IMPLEMENTED | Replace fitting definition at existing ports, retain adjacent pipe and occurrence identity |
| DEC-001 | Decision | P0 | ACCEPTED | Cycles move selected rigid endpoint group with warning; no automatic loop closure inference |
| RISK-008 | Risk | P0 | IN_PROGRESS | In-place replacement dimensions, open branch retention and exact history |
New branch command wired to existing network inspector and acknowledged authority; uses selected span as stretch boundary, traverses explicit route/pipe/port edges, preserves existing gaps and unrelated records. Replacement inspector submits explicit dimensions; type change clears prior fitting-specific geometry/mass, preserves common fields and authored port IDs. Tee removal retains existing branch as open endpoint; new branch requires explicit coordinates or is unresolved with warning. Replacement does not automatically resize or relocate surrounding pipe; reducer transition and mismatched face-to-face are advisory. Four real-worker tests exercise graph scope, loop, replacement and undo/redo. No mock or new operational gate. CI pending.

## 12. G02 Stage 10 — radial fitting direction and connected pipe sizing
Stage 9 candidate c6987f8cf90bc6a80042743ae1b4dbc0f81804ee: 201/201 engineering, 54/54 renderer, independent DXF and actual Windows passed, all four workflows. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48095881897/job/147581718770), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48095881897/job/147581719677).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-010 | Defect | P0 | IMPLEMENTED | Invalid explicit direction silently selected an automatic radial direction |
| IMP-014 | Improvement | P0 | IMPLEMENTED | Explicit arbitrary radial XYZ for sloped tee/eccentric reducer in HUD and macro |
| IMP-015 | Improvement | P0 | IMPLEMENTED | Connected pipe-only sizing with fitting boundaries and override policy |
| ISS-011 | Defect | P0 | IMPLEMENTED | Spec templates omitted actual OD/wall; nominal edits retained stale physical dimensions |
| RISK-009 | Risk | P0 | IN_PROGRESS | Inheritance, actual physical dimension provenance and arbitrary radial orientation |
New sizing command copies source effective size/schedule/actual OD/wall to reachable pipe records via explicit endpoint links. Fitting ports are not traversed, conflicting local properties stop propagation unless user chooses overwrite. Missing physical dimensions remain null with warning. No pipe geometry relocated, no catalog values assumed. Existing AUTO is retained only when explicitly requested; invalid radial direction retains unresolved fitting. Only perpendicular tee geometry at arbitrary radial orientation is supported; general nonorthogonal junction mesh remains pending. Four tests include actual worker and analytical vectors. Existing broad bulk property command remains; new sizing is a separate explicit operation. CI pending.

## 13. G02 Stage 11A — support restraint engineering
Stage 10 6c4b693063af8c03cbc99b0df55431f4a18ab5e8: 205 engineering + 54 renderer, independent DXF and Windows passed. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48098145457/job/147589806130), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48098145457/job/147589805418).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-012 | Defect | P0 | IMPLEMENTED | Restraint labels do not resolve physical direction; node support lacks authored restraints |
| IMP-016 | Improvement | P0 | IMPLEMENTED | Shared add/update/remove restraint records, station Inspector, node-support preset parity |
| IMP-017 | Improvement | P0 | IMPLEMENTED | Global/custom/axial/lateral resolved axes and schedule warning; rotate local radial reference |
| RISK-010 | Risk | P0 | IN_PROGRESS | Global versus local rotation, exact history and support station parity |
Missing or parallel directions remain unresolved with warnings. No force/stiffness or solver values invented. Global axes remain fixed on rotation; pipe-local authored reference rotates with rigid host. Existing preset semantics retained. Node-based local restraint cannot resolve without host direction. Three new tests include actual worker, independent analytical basis, immutable row editing. No new operational gate. CI pending.

## 14. G02 Stage 11B — node-bound support and macro parity
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| IMP-018 | Improvement | P0 | IMPLEMENTED | Shared restraint edits for legacy node-bound support with exact node binding |
| IMP-019 | Improvement | P1 | IMPLEMENTED | SUPPORT_RESTRAINT, REPLACE_FITTING, MOVE_BRANCH, PROPAGATE_PIPE_SPEC macro commands |
| DEC-002 | Decision | P1 | ACCEPTED | Existing synchronous macro compatibility shares the same network capture/prepare/merge kernel |
| RISK-011 | Risk | P0 | IN_PROGRESS | Node support metadata and worker history; async/sync parity |
Inspector uses existing auxiliary authority for node-bound support edits; no second support record is created. Three further real-worker falsifiers test node-bound editing and replay, connected engineering macros and station support macro. Total six new tests across 11A/B. No hidden physical defaults. The node-bound support without explicit host segment still does not infer pipe-local orientation. General nonorthogonal junction mesh remains deferred. No solver claims or merge. Stage 11B CI pending.

## 15. G03 Stage 12A — heterogeneous support material accounting
Stage 11B 11466d394c7104d17ef09b49d1799605df2f78d7: 211 engineering + 54 renderer, independent DXF, all four workflows and Windows browser passed. [Runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48101487163/job/147601698061), [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48101487163/job/147601698852).
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-013 | Defect | P0 | IMPLEMENTED | Single density assumed for heterogeneous support parts |
| IMP-020 | Improvement | P0 | IMPLEMENTED | Authored material and density per part, exact union volume, material-level mass and schedule |
| RISK-012 | Risk | P0 | IN_PROGRESS | Conflicting overlap and missing density, legacy geometry and native roundtrip |
Six-column rows retain component material/density; eight-column rows explicitly own material/density. Same material/density overlaps count once; conflicting ownership leaves overlap mass unresolved and geometry intact. Known partial mass and per-material quantities reported separately. Explicit authored dry mass retains priority. No catalog values inferred. Three new analytical and worker tests. No new operational gate. CI pending.

## 16. G03 Stage 12B — physical MTO and contents accounting
| ID | Type | Priority | Status | Summary |
|---|---|---|---|---|
| ISS-014 | Defect | P0 | IMPLEMENTED | Nominal MTO grouping conceals actual wall/density variants |
| IMP-021 | Improvement | P0 | IMPLEMENTED | Detailed physical groups derived from same incremental quantities; nominal compatibility summary retained |
| IMP-022 | Improvement | P0 | IMPLEMENTED | Explicit contents identity and fill fraction, stale density invalidation, structural support zero capacity |
| IMP-023 | Improvement | P1 | IMPLEMENTED | Circular section valve and flange lateral external area |
| RISK-013 | Risk | P0 | IN_PROGRESS | Known coverage, physical grouping incremental replacement and quantity basis |
Authored fill fraction is configurable in project defaults, specifications and properties; absence retains the previously existing full-capacity calculation and is documented. Explicit null or invalid fraction produces unknown contents mass; explicit zero is empty. Fluid identity substitution invalidates inherited density. Physical grouping separates actual OD/wall, outlet dimensions and densities without changing original nominal rows or counting components twice. External area is lateral skin, excluding bore, end faces and bolt holes; arbitrary elliptical/eccentric fitting area and nonorthogonal tee topology remain outstanding. Support assemblies have no process capacity, insulation remains unknown unless explicitly specified. Six new tests across 12A/B. CI pending; no merge.

## 17. Stage 12C — actual browser reconciliation
Stage 12A commit 18bd74d: engineering 214/214, renderer 54/54, independent DXF passed. Actual Windows step failed despite workflow summary success: [browser log](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48103466202/job/147608739791). Existing browser fixture filled all inputs by flat index assuming six per row; added material/density fields misaddressed the second row. Corrected test selects actual geometry per row, retains independent original 0.000528 m³ and restraint checks, and adds explicit CS/AL 10.55 kg browser calculation. Production UI now exposes explicit part material/density override checkbox, preserving explicit blank density even when both material columns are blank; legacy six-column rows remain inherited. Detailed MTO distinguishes absent full-capacity basis and explicitly unknown fill fraction. Existing tests are not disabled. Latest exact-head CI pending. No merge.

## 18. OnBoard IR Stage 2 — G03 Stage 13A contact topology
Parent 83e23e6232c73fee6dfbaba606f4f7278a08136d matches live draft PR. R02 received 55,046 bytes; independently hashed SHA-256 8af38227b49fbe663697e40fa93f63167d86a837627be5bcf93f8c3f95fe2c8a. Prior Stage-1 conversation summary recovered, no sealed native return found; exposed source-grounded review, not cold independence. Prior Owner authorization for corrective programming recovered; no merge authority. Authored changes are SELF_REVIEW. Initial findings: ISS-002 same-route coordinate coincidence incorrectly labels contact connected; explicit cross-route topology missed. ISS-003 external-area definitions mixed; IMP-003 perpendicular tee only and eccentric/elliptical area unresolved; IMP-004 full snapshot, tree and worker recreation, pipe-pipe detailed contact omitted; QST-002 repeated density inheritance unresolved. DEBT-001 still relevant. Retain existing native export topology semantics, share its port-reference projection and consume exact model in contact capture. Alternative coordinate tolerance tuning rejected: it cannot prove identity. Do not infer adjacency from a transitive route/network connection. Insulation remains interference rather than a connected-port contact. Imported references without authoritative node mappings remain unclassified as connected. No editing/saving/export restrictions. Tests: three critical wrong-topology cases plus general removal and export parity, plus renderer capture integration. All NOT_RUN at publication; execute existing CI (node --test tests/engineering-runtime.smoke.mjs and tests/engineering-fitting-walls.test.mjs). No performance improvement claimed. Parent actual logs: Windows support 2 parts, 0.000528 m3, 1 restraint, 10.55 kg; independent ezdxf actual 3 meshes. Local Git clone unavailable (DNS). Remaining G03-D/E and G04/G05 unchanged.

## G03 Stage 13B — authored oblique junction and physical lateral surfaces
Parent a417af26a73cfe2b210a0324e3060574608a288b: [runtime](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48111178203/job/147636307908) 222/222 including five G03E falsifiers, renderer 54/55; [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48111178203/job/147636308550) passed. Test pipe omitted SOURCE=route-engine, so no entity captured; corrected fixture, not weakened assertions.
IMP-003 / ISS-003: authored CP fixes actual branch axis; absent CP retains previous perpendicular record semantics. Common physical wall, jacket, MTO and renderer kernel; eccentric reducer and elliptical valve lateral area and tee outer skin excluding port faces/bore. General Boolean, non-box support and unified support/pipe paint-area semantics remain. Oblique route insertion still constrained in editor/route-append-tee.js. Alternative independent Boolean engine rejected for this exact circular junction geometry. Isolated numerical checks executed on the same function bodies: CF01 45 degree oriented wall {"expected":0.004931618698515546,"actual":0.004930481726275869} PASS; CF01 90 degree oriented wall {"expected":0.005016932368195611,"actual":0.0050157862980816275} PASS; CF01 135 degree oriented wall {"expected":0.004931618698515546,"actual":0.004930481726275895} PASS; CF02 invalid center null PASS; CF03 equal tee area {"area":0.6111503837843995,"equal":0.6111503837897545} PASS; GF01 eccentric area {"e":0.14425983732394504,"concentric":0.1433217155903711} PASS; GF02 elliptical perimeter {"ellipse":0.1701700073338466,"ramanujan":0.17017000733384577} PASS. Added three critical and two general integrated tests plus renderer parity; full CI pending. No gate, mock or merge.

## G03 Stage 13C — oblique tee command integration
Parent d9cd8993cf3b5dda0b0b96f4376a56785bf848ee: [CI](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48115118888), runtime 226/227, all ten G03D/E tests passed, Windows job succeeded. Legacy test expected null eccentric area; replaced obsolete expectation with independent 8192-panel midpoint integration (0.09848262682858983 m²), retaining unknown-axis negative control. Renderer regressions were not reached in failed Linux job.
IMP-003: HUD/macro use the same branchDirection field with explicit AXIS: prefix, preserving unprefixed radial and AUTO behavior. Route append accepts nonparallel branchDelta, rejects collinear branch. Resolved tee CP derives from authored symmetric run endpoints; native auto conversion publishes its authored center. Known oblique face/dimension incompatibility preserves original pipe and unresolved fitting, existing nonblocking record semantics; no default dimensions added. Alternative reinterpretation of old XYZ strings rejected because existing macros rely on radial projection. Added five real authority/macro regressions (not run locally). Isolated function/analytic checks: CF01 explicit 45 degree x 0.7071067811865475 PASS; CF02 explicit 135 degree x -0.7071067811865475 PASS; CF03 parallel rejection null PASS; GF01 zero vector rejection null PASS; GF02 independent eccentric area reconciliation 0.09848262682858983 PASS. General nonconvex shell intersection, non-box supports, uniform surface basis, persistent contact cache remain. No merge.

## G03 Stage 14 — shell boundary and persistent contact ownership
Parent a6c6dd8fc999556ae77e9c0576c5136e3822ddb1: [runtime and renderer](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48116806493/job/147656320292) 232/232 + 56/56; [Windows](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48116806493/job/147656320938) passed; four workflows successful. Stage 13C integrated oblique editing five tests and Stage 13A renderer capture passed.
ISS-004: nonnested overlapping shells passed material normalization and double counted material. Reuse exact triangle SAT in bounded cross-shell BVH; reject intersecting/ambiguous authored shell sets as unquantified, retain sources; explicit two-operand Boolean still works. Connected single-shell self-intersection remains unresolved. IMP-004: persistent 3D index with overflow and exact geometry/transform/port comparison, stable pair identities and local invalidation (including link changes); cache only complete row/pair scans, reuse valid existing pair results; per-pass volume budgets remain, force full rescan offered. Worker retained across scans within open dialog; full capture/transfer and comparison still O(N), no claim of fully incremental renderer transport. Physical pipe pairs enabled in UI configurable settings; schematic envelopes remain distinguished. Clearance distance and asynchronous multi-revision capture still pending. Alternative full-scan BVH rebuild rejected; 3D grid uses configured cell width and bounded per-object membership, long objects use overflow. New settings visible through existing runtime editor. No operational gate or mock.
Executed isolated same-function tests: [{"name":"CF01 crossing nonnested shells","ok":true,"value":true},{"name":"CF02 nested disjoint boundaries","ok":true,"value":false},{"name":"CF03 separate shell boundary","ok":true,"value":false},{"name":"GF01 elevation-aware query","ok":true,"value":["A","C"]},{"name":"GF02 moved/deleted candidates removed","ok":true,"value":[]},{"name":"scale 10000","ok":true,"value":["1","0"]},{"name":"scale 100000","ok":true,"value":["1","0"]}]; synthetic spatial index measurements [{"objects":10000,"initialMs":51,"localMs":1,"candidates":2},{"objects":100000,"initialMs":1059,"localMs":0,"candidates":2}]. These are not whole-model application benchmarks. Added three critical/two general production tests and physical pipe capture regression; pending CI. General non-box supports and consistent surface area still open. No merge.

Stage 14 follow-up: 4a0d87013abc937435a65780047b3af1f78bcdf8 [runtime job](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48118507507/job/147662371112) actual 237/237 and renderer 57/57, all six new tests passed. Windows still running at inspection. Empty successful contact scan was incorrectly treated as invalidated when there were no AABB candidates; retain explicit complete flag, including zero-pair result. Added actual negative-control test. No unrelated production changes; candidate CI pending.

Stage 14 browser correction: [actual Windows job](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48118507507/job/147662371836) failed at tests/engineering-batch-c-browser.mjs:22 because old button label was removed; earlier real contact/Boolean/support browser outputs executed successfully, but overall Windows FAIL. Updated locator and added real same-worker cached and forced-full-rescan assertions. Direct worker callers without explicit cell size use existing configurable runtime setting initial value, not invalid grid coordinates. Added reusable four-scale benchmark script. Container Node v22.16.0 isolated same production grid-class body benchmark, 100 sparse edits per scale, five independent brute-force comparisons per scale: 10k init 59.734 ms, p95 .0468 ms, heap 8.1 MiB; 100k 247.45 ms/.0744 ms/45.6 MiB; 500k 643.362 ms/.0886 ms/209.4 MiB; 1m 1443.778 ms/.0884 ms/415.9 MiB. Max four candidates each, 20/20 brute-force matches. These are synthetic mixed physical bounds, not full contact calculations or full-app measurements. Reproduction script imports actual grid in repository; CI/browser successor pending.

## G03 Stage 15A — delta capture and physical clearance
Parent b50540736a8d220be280c83c90f1b786cfe3277c [CI](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48119263559) 238/238 runtime, 57/57 renderer, all four workflows, Windows browser first 0/3, cached 3/0, forced 0/3 reused/recomputed; exported 0.00040000000894 m³ vs 0.0004 expected. IMP-004: capture cache exact source signature and authored topology keys, configurable retention budget; changed component subset rebuilt with existing worker geometry service, shared mesh assets transferred once per worker session, revisioned deltas with removal/retirement and atomic receiver validation. Reference GLB still recaptured; source identities/signatures, topology and metadata still scanned O(N); worker registry materializes occurrence list; not full O(delta) nor million-component browser claim. No new geometry fallback. Physical clearance configurable, triangle nearest distance after contact and containment checks, schematic clearance distinguished. Exact result on tessellated surface, no analytic clearance claim. Isolated same-function checks: [{"name":"CF01 shared mesh transferred once","ok":true,"observed":{"transferredBytes":84,"upserts":2,"removed":0,"newMeshes":1}},{"name":"CF02 only changed transform transmitted","ok":true,"observed":{"transferredBytes":0,"upserts":1,"removed":0,"newMeshes":0}},{"name":"CF03 deletion preserves shared mesh","ok":true,"observed":{"transferredBytes":0,"upserts":0,"removed":1,"newMeshes":0}},{"name":"GF01 stale revision rejected without mutation","ok":true,"observed":3},{"name":"GF02 independent 25 mm parallel clearance","ok":true,"observed":0.025},{"name":"GF03 skew edge distance","ok":true,"observed":0.010000000000000002}]. Added five integrated runtime, one renderer, expanded actual browser checks; CI pending. Alternative all-mesh retransmission rejected. General supports, self-intersections, consistent quantity basis remain. No merge.

## G03 Stage 15B — simple authored polygon support prism and area basis
Parent 040fda57fc072cd19a8f886f83384cc37c453df0 actual [runtime/renderer logs](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48120525408/job/147669538891) 243/243 + 58/58, all six new checks passed; Windows pending at inspection. IMP-003 / ISS-003: POLYGON_PRISM uses ordered local length,width vertices, explicit normal thickness and center offset, existing authored frame and material density. Concave simple polygons triangulated by ear clipping; crossing or ambiguous outlines return unknown and original support remains editable. Existing orthogonal box assembly unchanged. Renderer and DXF MESH use same prism buffers; PCF application extension retains authored profile and vertices; external reader may not interpret extension. Separate piping lateral and support exposed area in UI/CSV and inventory fields; legacy externalAreaM2 retained internally for compatibility, not a paint total. General holes, swept/curved supports, overlapping heterogeneous arbitrary solid unions and single-shell self-intersection remain unresolved. Five isolated same-function checks: [{"name":"CF01 concave L hand area","ok":true,"actual":15000},{"name":"CF02 closed oriented prism and volume","ok":true,"actual":0.00030000000596046425},{"name":"CF03 self-crossing polygon rejected","ok":true,"actual":null},{"name":"GF01 exposed area and perimeter","ok":true,"actual":{"perimeter":700,"area":0.044}},{"name":"GF02 reversed winding invariant","ok":true,"actual":15000}]. Added five integrated runtime, one actual renderer check; pending exact-head CI. Alternative approximate box decomposition rejected because authored concave outlines should be preserved. No new operational gate or mock; no merge.

## Stage 16A — perforated polygon supports and nonincident self-intersection
Parent a3afab6795a452a9b16a5c7df7f0e0cd56be3dce [CI](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48121213156) actual 248/248 runtime, 59/59 renderer and Windows; four workflows passed. IMP-003: explicit supportPrismHoles field; each ring authored, | delimiter between rings. Validate strict containment, no touching/crossing/nested hole rings; existing vendored Earcut for cap tessellation; verify cap area and ring boundary incidence; reversed inner walls; exact analytical material and exposed area. Existing UI/macro and engineering geometry extension carry field. No new dependency. ISS-005: edge-manifold alone did not establish valid material. Reuse bounded triangle BVH and SAT for nonincident triangle crossings, including convex-volume path; invalid material returns unresolved, source retained. Shared-edge/vertex fold intersections remain incomplete; no claim universal self-intersection detection. Six isolated checks: [{"name":"CF01 nonincident folded cube detected","ok":true,"actual":{"v":[1,1,-1],"hit":[0,2]}},{"name":"CF02 normal cube no crossing","ok":true,"actual":null},{"name":"CF03 interior hole accepted","ok":true,"actual":true},{"name":"GF01 touching hole rejected","ok":true,"actual":false},{"name":"GF02 overlapping holes rejected","ok":true,"actual":false},{"name":"GF03 nested holes rejected","ok":true,"actual":false}]. Five new integrated tests (including native PCF/UXML/DXF hole semantics) pending CI. Remaining heterogeneous arbitrary union and full model delta ownership. No merge.

## Stage 16B — compact GLB authored metadata and independent file worker
Parent 0589b690d424ca690bc87525f3d89f3e229a8997 [runtime logs](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48123913204/job/147681645665) 253/253 runtime and 59/59 renderer, all five new G03D3 checks passed including native PCF/UXML/DXF hole roundtrip. Windows pending at inspection. G04: reuse existing portable-project exact mesh dedup and compact history in GLB asset.extras; compact setting existing Runtime settings controls format, v1 legacy and non-engineering GLB remain readable. Current GLB source reference remains EREF binary chunk; BIN and unrelated chunks retained. Existing project I/O pool handles metadata encode/decode with transferable output and current reference bytes; caller keeps original input buffer for nonblocking local retry with explicit warning. UI export and restore wired to shared pool. No claim of bounded full-file streaming: GLTFExporter visual creation, original/copy bytes and state structured clone still whole-file work. Five actual worker/native regression cases added: compact history/undo/redo and unchanged BIN; distinct historical EREF source; corrupt/missing asset recovery; legacy/plain input; reference replacement. Exact-head execution pending. No merge.
