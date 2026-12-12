# PR37 — 3D Edit architectural recovery · R01
## 0. PR Mission Control
| Field | State |
|---|---|
| Mission | Real engineering command execution and physical topology, no icon patches |
| Source issue | Owner screenshot, almost all icons appear nonfunctional; ASIM-1885 gaps |
| PR | [#37](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/37), draft OPEN |
| Branch | fix/3d-edit-command-architecture-r01 |
| Base | daa5f69224c0cd872a3c8fc8c732bd38ddf4b4f2 |
| Prior implementation HEAD | f05b09df86ea0bdcfdaa3d71dea70170bc9a1cd6 |
| Current HEAD | Read PR ref; this report is included in the next consolidated commit |
| Current stage | 2 — production implementation + targeted verification |
| Last completed stage | 1 — workreport initialized, draft created |
| Engineering status | IN_PROGRESS; 10 pure-function assertions passed, actual ASIM and Chromium pending |
| Exact next action | Inspect current Windows D-drive Chromium workflow result and screenshots; reproduce failures against actual source; finish WP-A–E |
## Handover in 60 seconds
The first architectural checkpoint replaces direct DOM click forwarding with a shared command plane for the toolbar/palette/context menu; exact canonical identities resolve spans; real copy and scoped deletion use the existing authoritative network transaction path. Connected-but-separated ports now appear in TopoFix, not a blanket closure. This commit strengthens delete semantics by detaching obsolete links and inline bindings without moving neighboring geometry, and stable copy IDs make preview/apply consistent. Existing source tests specify 279 records, 43 pipes, 139 supports, 22 true 3.2 mm gaskets and three larger discontinuities (400, 424.264, 610 mm), with duplicate reconciliation witnesses. Those are prior test assertions, not newly reproduced observations. Highest risk: real imported-model topology, source/export and browser interactions remain unverified. No merge.
## 1. Mission and Engineering Intent
Keep route/CAD engines and project history authoritative. Preserve source geometry and provenance. No arbitrary snap, no mesh-only edits, no second model, no mock or release gate. Existing Windows Chromium workflow runs real source regression. R01 concept: https://docs.google.com/document/d/1Zb--suzXCJK4wLNhszAupJ9FeGRAkrWI/edit.
## 2. Mission Status
| Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| WP-A exact pipe resolver | P0 | IMPLEMENTED | 2 | attributes/metadata/canonical ID; 43-pipe test added; full 279 record coverage remains |
| WP-B shared dispatcher | P0 | IMPLEMENTED | 2 | toolbar/camera/palette/context; 10 direct checks; all HUD/keyboard result paths remain |
| WP-C copy/delete | P0 | IMPLEMENTED | 2 | real copyNetwork and deletePipeScope, stable preview identity; browser tests added, not run |
| WP-D connected-separation diagnostics | P0 | IMPLEMENTED | 2 | reports existing gaps; gasket classification and all real repairs remain |
| WP-E integrated verification | P1 | IN_PROGRESS | 2 | existing D-drive browser workflow extended; actual results pending |
## 3. Engineering Item Register
| ID | Type | Severity | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | IMPLEMENTED | Real scoped deletion with link/port disposition | yes |
| ISS-002 | Defect | P0 | IMPLEMENTED | Direct network copy with stable prepared IDs | yes |
| ISS-003 | Defect | P0 | IMPLEMENTED | Exact span identity; reject conflicts | yes |
| ISS-004 | Defect | P0 | IN_PROGRESS | Dispatcher errors persist; legacy nested editor errors remain | yes |
| ISS-005 | Defect | P0 | IN_PROGRESS | Common command dispatch; complete descriptor/state migration remains | yes |
| RISK-008 | Risk | P0 | IN_PROGRESS | Connected-but-separated ports visible; classify intent and actual geometry | yes |
| RISK-010 | Risk | P0 | INVESTIGATING | Preserve all true gaskets and source topology; no arbitrary closure | yes |
| RISK-015 | Risk | P0 | INVESTIGATING | Scoped deletion source export and attachment binding require real witness | yes |
| RISK-016 | Risk | P1 | INVESTIGATING | Browser environment blocked locally; existing Windows workflow is fallback | yes |
| DEC-013 | Decision | P0 | ACCEPTED | Reuse authoritative engines, existing workflow and one draft | yes |
## 4. Evidence
10 targeted dispatcher/resolver assertions executed on production function bodies before first commit. New node test and 43-pipe, copy/delete/undo actual ASIM cases added to existing tests. Actual toolbar copy/delete browser journeys added to existing D-drive workflow. No runtime results claimed yet; no new gates. Direct Chromium navigation blocked in the assistant environment.
## 5. Next five tasks
1. WP-A enumerate all 279 source records and rendered IDs, exact pick/tree/port mapping.
2. WP-B finish command applicability, status channels, draft invalidation, actual all-control interactions.
3. WP-C verify source-backed move/rotate/reroute/copy/delete and persistence, 20 editing scenarios, 100 history cycles.
4. WP-D measure and classify actual 22 gaskets / three larger gaps, retain all genuine gasket geometry; check lateral and competing cases.
5. WP-E 30 actual workflows, 300 profiled operations, 3 viewport sizes, 7 critical + 3 general falsifiers. No merge.
