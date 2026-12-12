# PR37 — 3D Edit architectural recovery · R01
## 0. PR Mission Control
| Field | State |
|---|---|
| Mission | Real engineering command execution and physical topology, no icon patches |
| Source issue | Owner screenshot, almost all icons appear nonfunctional; ASIM-1885 gaps |
| PR | [#37](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/37), draft OPEN |
| Branch | fix/3d-edit-command-architecture-r01 |
| Base | daa5f69224c0cd872a3c8fc8c732bd38ddf4b4f2 |
| Prior implementation HEAD | be47b36882934acf4f16133fd03b53e7d0b062c7 |
| Current HEAD | Read PR ref; this report is included in the next consolidated commit |
| Current stage | 2 — production implementation + targeted verification |
| Last completed stage | 1 — workreport initialized, draft created |
| Engineering status | IN_PROGRESS; prior Chromium artifact captured canonical-ID search failure despite green advisory step; R02 fixes and new checks submitted |
| Exact next action | Inspect exact new HEAD actual browser artifact and test logs; fix real Copy/Delete/TopoFix/roundtrip failures, then finish command lifecycle and performance |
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

## 6. R02 consolidated production checkpoint
Prior exact-head workflow 49002018029, artifact 16627544934: actual Windows Chromium screenshot and independent-failure.json record TimeoutError on [data-source-id] after canonical component ID was entered. Actual ASIM loaded 279 records, 13 branches, 101 source warnings in 159 ms (application-reported). The advisory step reported success despite the captured failure. Three other workflows completed successfully at prior HEAD; remaining runtime jobs not yet complete when observed. No claim of passing scope interactions.
- ISS-017 (P0): canonical search excluded live ID when source label existed. Read-only identity index matches live ID and source alias, refuses ambiguous alias selection, tracks historical source rows and branch metadata. Source coverage visible in tree and live ID in inspector.
- ISS-018 (P0): model sync overwrote operation feedback. Separate status channels, command descriptor advisory and per-command busy state; scope drafts disposed on changed selection or revision, TopoFix retains its own analysis lifecycle. No additional admission gate.
- IMP-019 (P0): preview deletion through same authoritative network transaction; show removed pipe overlay, retain original model until apply. Test checks immutable preview and exact undo.
- IMP-020 (P0): distinguish physical gasket thickness from interface gap; report axial and lateral offsets and existing-link separation, inspect gasket faces in existing worker. No blanket snap and no new repair threshold.
- IMP-021 (P1): actual ASIM test extends source row accounting to 279, 43 pipes, 139 supports, and 22 gasket bodies, actual Chromium canonical search/copy/delete/gasket journeys. Tests added to existing workflow only. R02 exact-head browser proof pending.
### Next five tasks (R03)
1. Verify 279-row inventory and actual canvas picks, including nonpipe records and branch metadata, against R02 artifacts; 100% accounted for.
2. Exercise every registered command (including display, history and keyboard); finish typed result feedback for nested editors and selection scope semantics.
3. Real ASIM copy/delete plus 20 move/rotate/reroute journeys, 100 undo/redo and source exchange. Check exported deletion does not resurrect source link.
4. Review actual 22 gasket bodies, 3 duplicate witnesses and lateral offset candidates; compare source and render coordinates; verify topology repairs with undo.
5. 30 actual browser workflows, 300 timed operations and 3 viewport sizes; report 7 critical + 3 general falsifiers, screenshot evidence and unresolved cases. No merge.
