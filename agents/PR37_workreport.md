| Engineering status | IN_PROGRESS; R07 actual browser regression, menu captures next family click; R08 correction pending Chromium |n Control
| Field | State |
|---|---|
| Mission | Real engineering command execution and physical topology, no icon patches |
| Source issue | Owner screenshot, almost all icons appear nonfunctional; ASIM-1885 gaps |
| PR | [#37](https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/37), draft OPEN |
| Branch | fix/3d-edit-command-architecture-r01 |
| Base | daa5f69224c0cd872a3c8fc8c732bd38ddf4b4f2 |
| Prior implementation HEAD | 13f97b540eff0233101d8608bf3ffef1c410dfd8 |
| Current HEAD | R07 production commit 5b59db018d11d69c73f3abd6c887bbcf5731656a; subsequent evidence-only commit contains no production changes; resolve PR ref |
| Current stage | 2 — production implementation + targeted verification |
| Last completed stage | 1 — workreport initialized, draft created |
| Engineering status | IN_PROGRESS; R06 actual 20 distinct edits, 100 history pairs, 30/30 selectable, 27 connected + 18 catalogue cases; R07 runtime pending |
| Exact next action | Read R07 exact production-code browser evidence; complete residual domain-specific command effects and support/inline preview fidelity |
## Handover in 60 seconds
R07 exact documentation successor b87af9e57978404567a8c27cf15182b20472dbde artifact 16630949634 (23 files) contains independent-failure.json: assertion filtered.hit.family===target.type failed. Screenshot shows SUPPORT selector and open post-overlap action menu over the support. Source inspection confirms programmatic/keyboard family change did not close menu; stale lastPick read when click hits menu. Prior R06 evidence remains valid only for prior revision. R08 closes menu on family/mode/tolerance changes, selection and view actions, records monotonic fresh pick receipts, preserves explicit context continuation only for same publication; exposes exact coincident support positions and occurrence choice in inspector, no merged restraints or rounded coordinates. Actual browser tests require fresh receipts, camera preset outcomes, and support host editor. Secondary Copy and actual support Move mutation not yet observed on R07 due early failure. No merge.
## 1. Mission and Engineering Intent
Keep route/CAD engines and project history authoritative. Preserve source geometry and provenance. No arbitrary snap, no mesh-only edits, no second model, no mock or release gate. Existing Windows Chromium workflow runs real source regression. R01 concept: https://docs.google.com/document/d/1Zb--suzXCJK4wLNhszAupJ9FeGRAkrWI/edit.
## 2. Mission Status
| Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| WP-A canonical identity/picking | P0 | IN_PROGRESS | 2 | R06 27/30 direct + family, 30/30 incl chooser; 3 coincident supports remain |
| WP-B shared dispatcher | P0 | IN_PROGRESS | 2 | R06 32/32 reachable; 9 camera invocations; full domain-specific outcomes incomplete |
| WP-C authoritative editing | P0 | IN_PROGRESS | 2 | R06 20 distinct ASIM edits + 100 exact pairs + 27 connected + 18 catalogue; R07 delta pending |
| WP-D physical topology | P0 | VALIDATED | 2 | R06 all 3 repairs, 22 gasket/139 support projected geometries retained; actual mesh witness remains |
| WP-E integrated verification | P1 | IN_PROGRESS | 2 | R06 integrated JSON 300 submissions, 12 native transactions, 20 switches, errors []; R07 pending |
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
| ISS-032 | Defect | P0 | IMPLEMENTED | Screen-radius and actual ray miss-distance correction; verify R05 actual picks | yes |
| IMP-033 | Improvement | P0 | IMPLEMENTED | Explicit overlap-owner selection, no hidden geometry mutation | yes |
| IMP-034 | Improvement | P1 | IMPLEMENTED | Nested edit mutation feedback | yes |
| QST-035 | Question | P0 | INVESTIGATING | 27 other-owner results: true occlusion versus incorrect pick | yes |
| RISK-036 | Risk | P1 | INVESTIGATING | Perspective broad-phase target depth may omit distant symbol hits; test actual perspective | yes |
| IMP-037 | Improvement | P1 | IMPLEMENTED | Cold-safe concept and separate IR prompts prepared, not delivered | yes |
| ISS-038 | Defect | P0 | IMPLEMENTED | Filtered selection and explicit overlap mode; direct thin/hosted component pick still under review | yes |
| RISK-039 | Risk | P1 | INVESTIGATING | Perspective far-plane conservative broad phase may cost more; measure actual scene | yes |
| IMP-040 | Improvement | P1 | IMPLEMENTED | Latest command dispatch result retained per registered command | yes |
| IMP-041 | Improvement | P0 | VALIDATED | R06 all gasket/support projected geometry equality across duplicate repair; actual mesh witness remains | yes |
| ISS-042 | Defect | P0 | IMPLEMENTED | Secondary Copy stable intent and source revision guard | yes |
| ISS-043 | Defect | P0 | IMPLEMENTED | Explicit support Move host/station and context selection→command | yes |
| ISS-044 | Defect | P0 | IMPLEMENTED | Inline previews include affected geometry; dispose competing drafts | yes |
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

## 7. R03 — source-aware authority and real-model workflow
R02 exact-head run 49003573018 artifact 16628997697: canonical search, copy preview/commit/undo, delete preview/commit/undo and gasket inspection reached by actual Chromium. 279 source records = 266 live + 13 branch metadata, 0 review. Screenshot at failure: 259 physical ports, 123 existing joints, 0 connected separations, 0 candidates, 3 review, 7 exposed terminals; 22 measured gasket bodies, three duplicate findings (610, 400, 424.264 mm, axial with 0 lateral). Actual failure was waiting for 2 duplicates after Apply, UI showed “Duplicate source witness changed”. Worker provenance stripped by source-only-model-fields.js; preview has it but live authority commit does not. Existing advisory success not proof.
- ISS-022 P0: source-dependent operations use existing ordered source-aware preparation worker and same publication/history; hot geometry worker remains source-light. History records that change source provenance replay on original store. Failed source preparation does not create no-op history. No second model or release gate.
- IMP-023 P0: exact source deletion receipts preserve historical ownership and explicit intentional break, separate from repair; export witness tests ensure removed owner absent and live link anchors valid. Authoritative original alias preferred over copied display labels.
- IMP-024 P0: TopoFix removed-only preview uses existing red removal overlay, stale Apply removed, typed errors reported, current report refreshed after external undo/redo.
- IMP-025 P1: keyboard Delete/undo/redo use same dispatcher on canvas; operation state cleared on draft close.
- IMP-026 P1: actual ASIM tests extended to 266 live + 13 branches, all 139 supports, source deletion/export and keyboard history; actual browser duplicate preview/apply/undo/redo/bulk all 3/undo assertions. R03 results pending. No arbitrary 3.2 mm snapping; preserve all 22 gasket bodies. Do not claim 20/100/300 targets complete.
### R04 next five
1. R04-A: actual 279 source inventory and viewport pick/tree parity across pipes, supports, fittings; address mismatches, 30 picks.
2. R04-B: complete all-control and nested command feedback/shortcuts; all registered commands, three viewport sizes.
3. R04-C: finish 20 actual Move/Rotate/Reroute/endpoints plus 100 history cycles and source project/export roundtrip; verify no resurrection of explicitly deleted source geometry.
4. R04-D: execute all three duplicate repairs on actual ASIM, preserve 22 gasket bodies, 139 supports, source receipts and physical coordinates; inspect before/after screenshots.
5. R04-E: 30 actual workflows, 300 operation measurements and 7 critical + 3 general real-model falsifiers; consolidate without new gates. No merge.

## 8. R04 consolidated recovery
R03 exact head 6ef28bb244272c0eb221728435104c5682693f83, run 49004744671, artifact 16629766498 contains 65 screenshots, no independent-failure entry. Screenshot R03-ASIM-all-three-duplicates-reconciled: 3 applied, 0 review attempts, 263 live + 13 branches + 3 reconciled = 279 historical; 253 ports, 123 existing joints, 0 connected separations/candidates/review, 7 exposed terminals, 22 measured gasket bodies. Actual real edit and reopened project screenshots exist. Log download unavailable at observation, so exact 20-edit count, exchange assertions and 100 history cycles not independently verified. The 390 px screenshot hides command entry point after horizontal scrolling; repaired duplicate screenshot shows isolated generic instrument marker between source faces. Source generic renderer uses a fixed 50 mm cube, not finite source length.
- ISS-027 P0: replace instrument cube with exact finite source port span when both endpoints exist. Explicit amber dashed chord/port markers, no invented body or dimensions; inspector explains representation. Full body geometry remains unavailable without source profile.
- ISS-028 P0: shared actual pick resolver, visibility-aware exact identity, no stale selected command context on blank right click; Ctrl/Meta modifiers consistent. Expose last pick for audit.
- ISS-029 P1: sticky command entry point, all registered camera and toolbar commands in same palette, bounded palette scrolling, keyboard remains shared. No new command implementation bypass.
- ISS-030 P0: endpoint/reroute typed warnings/errors and actual model-change feedback, no success message for no-op; branch fit failure visible.
- IMP-031 P1: actual browser journeys sample up to 30 component picks from six families, capture mismatches/occlusions separately, verify palette access across 1440/800/390 widths, 300 render timings with p95. Prior duplicate repair tests retained. No claim these new tests passed yet.
### R05 next five
1. Resolve actual pick observations across six families, all 30 targets and source-backed fitting visibility; preserve ports/supports.
2. Complete real control execution across three widths, not merely palette reachability; finish nested attachment/profile results.
3. Finish 20 genuine editing journeys and 100 undo/redo cycles; report actual per-operation evidence and persistence.
4. Verify three repaired duplicate regions and all 22 gaskets/139 supports in before/after source/renderer coordinates; distinguish instrument schematic span from true body. No fabricated dimensions.
5. Consolidate 300 measured frames, 30 workflows and actual critical/general falsifiers; review all screenshots; no merge.

## 9. R05 — actual pick and command feedback recovery
R04 exact 7951f6e2444e4236e59b3c8c18ff80275e79db46, run 49005627705 artifact 16630795429: 69 files, 30 actual clicks: 3 exact, 27 other owner/possible occlusion. 32 registry commands accessible at 1440/800/390. No failure JSON. Confirmed picker world floor 0.05 scene units and perspective fixed threshold; contributor to selection ambiguity, not yet independently proven cause of all mismatches. R05 screen-relative tolerance configurable in Display, exact surface-first ranking and explicit overlapping-owner context selection; native picker default unchanged. Nested attachment/network/profile mutations report errors/no-change and real commit outcomes. Existing browser journey extended to explicit overlap choice, actual camera commands at 3 widths, 100 toolbar undo/redo cycles and before/after actual gasket thickness/support inventory checks. R05 exact-head execution pending. IR package prepared at agents/onboard-ir/PR37 with cold-safe concept and distinct Stage 1/2 prompts + original roadmap. No independent reviewer assigned or return received. Next R06 tasks in ROADMAP.md. No merge.

R05 integration correction: preserve actual point hit miss distance rather than measuring closest-on-ray point, classify wide lines as tolerance hits, keep history snapshots browser-local and require exact before and after on each cycle; write partial counts on failure. Current exact-head Chromium still pending. R05 initial 11 direct numeric/ranking checks passed; integration additions require execution. No additional gates.

## 10. R06 production batch
R05 runtime artifact 16630732283, exact e69d73c0d3ababb5f92af953e35b08128c4f39eb: 68 PNGs and two JSONs, no failure JSON, 16 direct and 14 overlap resolutions out of 30; 100 history pairs completed, median 201.24 ms, p95 222.72 ms, max 326.05 ms. 32 registered commands reachable and 9 camera operations at 3 widths. Logs unavailable (404), so exact distinct edit count/300 timing values not established. Actual source repair and project reopening screenshots present. R06: configurable live component family filter and choose-overlaps mode in canvas (not scroll-hidden); no auto-pick of a different overlapping owner before explicit choice; ordinary default direct retained and native CAD unchanged. Perspective broad phase conservative to far visible plane, clip depth check and actual pixel narrow phase; profile extra candidate cost, no universal tolerance changes. Shared dispatcher retains latest result (invoked is not mutation proof), real browser family choice and 3-width checks. Full projected gasket/support geometry compared before/after real 3-duplicate repair; integrated JSON captures actual distinct edit IDs, frame timings, connected and catalogue results. R06 runtime pending. Next R07: (1) 30 actual direct/filtered/overlap picks; (2) all 32 commands with domain-appropriate actual outcomes across 3 widths; (3) >=20 distinct edit operations plus source export and 100 history pair preservation; (4) 22 gaskets and 139 support coordinates across three duplicate repairs, verify source vs renderer geometry; (5) 300 measured submissions and >=30 actual workflows, independent falsifiers and bounded perspective cost. No additional release gates, no merge. IR documents updated, not independently received or reviewed.

## 11. R07 production command recovery
Exact R06 13f97b540eff0233101d8608bf3ffef1c410dfd8 was still running at inspection: three other workflows successful, engineering run 49008072588 in progress, exchange artifacts present but no 3D browser artifact yet. Do not infer family-pick results or geometry invariance from R06 test submissions. R07 addresses source-inspected issues without waiting: (1) right-click overlap selection retains component command context after explicit owner choice, invalidates old menus on publication; (2) Move routes imported support to existing explicit host/station attachment operation rather than pipe-only failure; Cancel resets scope mode and domain/catalogue transitions dispose all competing drafts; (3) secondary network Copy retains the same generated identities across preview and commit, rejects blank/nonfinite delta and stale model, updates typed mutation status; (4) preview includes affected inline fitting/support geometry and finite instrument chords, without inventing bodies; (5) nested attachment/endpoint forms clear stale prepared result and retain precise operation outcome. Existing connected browser journey extended with actual secondary Copy/preview/apply/Undo identity witness. No new gate. Real R07 and prior R06 browser outcomes pending; 20 distinct edits, all 32 controls, 300 timings and physical coordinates remain unverified. R05 is last fully observed pick/history artifact. Next R08-A–E in roadmap. No merge.

## 12. R07 reconciliation — actual R06 evidence received
R06 exact 13f97b540eff0233101d8608bf3ffef1c410dfd8, artifact 16631531555 / run 49008072588: 68 screenshots, three JSON reports, no failure JSON, 16/30 direct + 11 family-filtered + 3 remaining explicit choices = 30/30 selectable. 20 distinct actual ASIM edited span IDs; 100/100 exact undo/redo pairs (median 280.43 ms, p95 307.19 ms); 27/27 connected and 18/18 catalogue UI scenarios on engineering fixtures; 12 native CAD transactions; 20 cross-tab switches, geometry/textures/canvas counts unchanged; 300 CPU render submissions median 10.2 ms, p95 26.6 ms, max 58.9 ms, not GPU frame latency; four canvas sizes, three command widths, 32 controls reachable, nine recorded camera invocations, errors []. Integrated return follows source exchange/reimport, project roundtrip and gasket/support projected-geometry equality assertions. It does not establish all 32 commands' functional outcomes, independent physical mesh coordinate verification or R07 runtime success.
R07 source functions 13/13 targeted Node v22 checks passed with matching Git blob SHA; first sandbox JS runner lacked structuredClone and was not counted. Code commit 5b59db018d11d69c73f3abd6c887bbcf5731656a remains unmerged, runtime 49008687145 pending. This evidence-only update does not alter production code. R08 residual work only: A — R07 exact-code secondary Copy preview/apply and support Move on three ambiguous support occurrences, right-click choice→command and stale draft/cancel; B — cover each of 32 command IDs by domain and actual effect, no repeated camera-only loops, 3 sizes where relevant; C — exercise changed inline fitting/support previews, actual IDs/coordinates and source export for R07 edits, retain prior 20/100/27/18 witnesses rather than repeat qualification; D — reconcile 37 physical support sites and 139 occurrences with actual renderer positions and 22 gasket face/body coordinates, verify three repaired regions and deliberate open terminals without invented body dimensions; E — investigate measured large-view/perspective picking and any p95 outliers, compare actual submission and interaction cost, close independent review handover. No solver/analysis, new gates or merge.

## 13. R08 production recovery
R07 exact documentation successor b87af9e57978404567a8c27cf15182b20472dbde artifact 16630949634 (23 files) contains independent-failure.json: assertion filtered.hit.family===target.type failed. Screenshot shows SUPPORT selector and open post-overlap action menu over the support. Source inspection confirms programmatic/keyboard family change did not close menu; stale lastPick read when click hits menu. Prior R06 evidence remains valid only for prior revision. R08 closes menu on family/mode/tolerance changes, selection and view actions, records monotonic fresh pick receipts, preserves explicit context continuation only for same publication; exposes exact coincident support positions and occurrence choice in inspector, no merged restraints or rounded coordinates. Actual browser tests require fresh receipts, camera preset outcomes, and support host editor. Secondary Copy and actual support Move mutation not yet observed on R07 due early failure. No merge.
ISS-045 P0 context lifecycle; ISS-046 P0 stale pick receipt; IMP-047 coincident support occurrence choice; IMP-048 actual camera effect feedback; IMP-049 actual support host editor witness. R08 tests submitted, not executed. R09 residual: 1) actual R08 browser recovery and secondary Copy/host move mutation; 2) actual remaining command effects including file, panel, catalogue and native paths; 3) source/mesh support and gasket geometry plus affected inline preview/export; 4) profile large perspective hit cost and outliers; 5) independent review handover and owner decision. Do not repeat completed R06 numerical targets as new work.
