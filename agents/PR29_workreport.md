# PR 29 engineering work report — G01 continuation

## 0. PR Mission Control

| Field | Current |
|---|---|
| Mission | Complete the R02 canonical engineering kernel, without regressing existing CAD |
| Source | Owner R02 plan (SHA-256 8af38227b49fbe663697e40fa93f63167d86a837627be5bcf93f8c3f95fe2c8a) |
| PR | #29, draft |
| Branch | work/engineering-e00-e04-runtime |
| Base | da3d65508b654a30d6d787ca9f219bb78349c164 |
| Reviewed HEAD | 2ae43120c224c1c80fcb639172ee02063378495e |
| Current stage | G01 Stage 3 — incremental network indexes |
| Last completed stage | G01 Stage 2 |
| Engineering | G01 implementation in progress |
| Validation | Stage 2: 228/228, four workflows, actual Windows step passed; Stage 3 CI pending |
| Current blocker | None; local repository network unavailable, use existing GitHub CI |
| Exact next action | Reconcile Stage 3 exact-head CI, then migrate remaining command/transport ownership |

### Handover in 60 seconds
Stage 2 is verified on exact head 2ae4312. Stage 3 shares occurrence positions across authority and network readers, indexes route/specification/connection/component scope, and scopes connected propagation. Immutable array publication remains; command-family migration and byte-aware transport remain unfinished. Highest risk: stale membership after rebinding or reordering; new tests exercise old revisions and branch aliases. Next: exact-head runtime/browser reconciliation and command migration.

## 1. Mission and engineering intent
Preserve physical connectivity and deterministic transactions while eliminating unnecessary work during local edits at large model scale. Reuse current authority, command kernels, dependency hints and history contract; retain legacy input compatibility until callers are reconciled. Do not invent engineering dimensions, add operational gates, or change CI requirements. No merge authorization.

## 2. Mission status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| G01-A/B fixed-order mutation path | P0 | IN_PROGRESS | 3 | Stage 2 passed; Stage 3 index changes implemented, CI pending |
| G01-C/D command parity | P0 | INVESTIGATING | 1 | Synchronous route-engine execute/undo/redo remain |
| G01-E history/hydration | P0 | IN_PROGRESS | 3 | Fixed-order history/receipt verified; hydration remains |
| G01-F byte-aware scheduling | P0 | NOT_STARTED | 1 | Existing scheduler retained |
| G02–G05 | P0/P1 | DEFERRED | 1 | R02 reconciliation; subsequent batches |

## 3. Engineering item register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | VALIDATED | Routine fixed-topology edits rebuild route maps and scan links/fittings | Yes |
| IMP-001 | Improvement | P0 | VALIDATED | Share fixed-position change metadata across history and normalized index | Yes |
| IMP-002 | Improvement | P0 | VALIDATED | Reuse exact committed history delta in worker receipt | Yes |
| RISK-001 | Risk | P0 | INVESTIGATING | Incorrect fast path may hide removed endpoints or lose replay order | Yes |
| DEBT-001 | Debt | P0 | ACCEPTED | Immutable array copies and legacy synchronous command families remain | Yes |
| QST-001 | Question | P0 | INVESTIGATING | Full persistent record-native representation versus ordered compatibility projection | Yes |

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
