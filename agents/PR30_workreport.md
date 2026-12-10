# CAT-01/CAT-02 catalogue consolidation and designer UX
## 0. PR Mission Control
| Item | Current |
|---|---|
| Mission | Contextual catalogue, exact dimension authority and shared designer inspector |
| Source task | Owner approved R01 audit: https://docs.google.com/document/d/1ygiRQ-dNYbUB9i23UV6l-Ft_f8DZJCTTKhlLUPlKzGw/edit |
| PR | #30 |
| Branch | work/cat01-catalogue-consolidation |
| Base | c9b00209fa5c6def49bc827462076b1d564527fa |
| Current HEAD | 0ebc54cca0a1a9addf825cb875ce44ddd508d4fc (code/test candidate; report revision follows) |
| PR status | Draft OPEN |
| Current stage | 6 — CAT-03 implemented; source placement verified; alias fix and Windows rerun pending |
| Last completed stage | 5 — CAT-02 60/60 Windows browser cases |
| Engineering status | CAT-02 validated (60/60); CAT-03 placement and replacement 30/30; 107+388+62 runtime passed, browser pending |
| Exact next action | Verify 48484353179 actual runtime and browser job logs; then CAT-04 exchange fidelity |
### Handover in 60 seconds
Owner instructed ‘ok next 2’. PCD canonical runtime snapshot contains 13,022 unique rows across nine families. 74/74 source + 388/388 engineering + 62/62 geometry passed at 0e53317; Windows step also passed. Latest e332b60 runtime: 76/76 source, 388/388 engineering, 62/62 geometry. New browser suite failed first pointer case; test projected raw piping coordinates instead of toThree. Corrected at 054bf7b; rerun pending. Highest remaining risk: selected geometry and source record consistency at insertion/replace/export. Next read exact job logs, fix observed issues, then CAT-03. No merge.
## 1. Mission and Engineering Intent
Protect correct component physical sizes and connections while reducing designer interactions. Reuse route commands and geometry. No fabricated dimensions, no new workflow gates, no mocks, no unconfigurable defaults. Unknown dimensions remain unresolved and manually editable with warnings. Scope CAT-01; UI inspector/context menu CAT-02 follows. 
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Exact resolution | P0 | VALIDATED | 3 | 65/65 catalogue tests, runtime job 148920890478 |
| PCD catalogue integration | P0 | VALIDATED | 4 | 74/74 source tests, 13,022 unique IDs, job 148928901801 |
| UI context and inspector | P1 | VALIDATED | 5 | 60/60 actual D-drive browser cases, 148932030525 |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | VALIDATED | incompatible ranked record removed as dimension authority | Yes |
| ISS-002 | defect | P0 | IMPLEMENTED | Browser UXML and designer use pinned snapshot; legacy synchronous UXML API retained | Yes |
| ISS-003 | defect | P0 | IMPLEMENTED | Designer HUD, auto fitting and async UXML share strict source resolver; PCF and legacy sync path remain | Yes |
| ISS-004 | usability | P1 | IMPLEMENTED | project schema moved to collapsible Project settings | Yes |
| ISS-005 | usability | P1 | IMPLEMENTED | select existing project material in contextual inspector; exact-grade upstream ASME authority still absent | Yes |
| ISS-006 | usability | P1 | IMPLEMENTED | piping context/double click + native CAD Properties entry | Yes |
| RISK-007 | risk | P0 | IMPLEMENTED | resolver supplies no incompatible record; downstream manual geometry still needs end-to-end verification | Yes |
| RISK-008 | risk | P0 | INVESTIGATING | nominal size unit identity and incomplete query ambiguity | Yes |
| DEC-001 | decision | P0 | VALIDATED | ranked alternatives separate from exact authority; manual path remains | Yes |
| ISS-009 | defect | P1 | ACCEPTED | masterdb record contract drops some normalized flange/valve geometry fields | CAT-01B |
| RISK-010 | risk | P0 | VALIDATED | 10,780 public entries = 8,959 IDs + 1,821 repeats; 4,064 runtime-only IDs; 1 public-only unresolved gasket. Use canonical runtime dataset | Yes |
| RISK-011 | risk | P0 | IMPLEMENTED | browser import requires explicit nominal or record ID; existing dimensions and previous revision retained | Yes |
| ISS-012 | defect | P1 | IMPLEMENTED | custom catalogue add initialized arbitrary size and zero mass/dimensions; now blank | Yes |
| RISK-013 | risk | P0 | IMPLEMENTED | attached source selection must retain route nominal size, class and schedule; reject conflicting exact match, manual remains | Yes |
| IMP-014 | improvement | P1 | ACCEPTED | live preview, replacement and alias/ranked search | CAT-03 |
| QST-015 | question | P1 | DEFERRED | exact ASME grade library; upstream only has project materials / incomplete grade identity | Follow-up |
| RISK-016 | risk | P0 | ACCEPTED | PCF, legacy synchronous UXML, all exchange fields and geometry fidelity need cross-view validation | CAT-04 |
| ISS-017 | defect | P0 | IMPLEMENTED | new CAT-02 test omitted piping-to-Three transform; corrected and added actual hit assertion; browser rerun pending | Yes |
| ISS-018 | defect | P1 | IMPLEMENTED | fixed crosshair replaced by production port preview | Yes |
| ISS-019 | usability | P1 | IMPLEMENTED | aliases and compatibility ranking; token fix validated | Yes |
| ISS-020 | usability | P1 | IMPLEMENTED | catalogue replacement through existing command | Yes |
| RISK-021 | risk | P0 | VALIDATED | wrong source nominal versus host preserves uncut pipe; override provenance stored | Yes |
| RISK-022 | risk | P0 | VALIDATED | no model mutation on preview; single in-flight preview; scoped worker | Yes |
| ISS-023 | defect | P1 | IMPLEMENTED | WN alias substring matched UNKNOWN; whole-token correction at 0ebc54c, runtime passed | Yes |
## 4. Planned falsifiers
Critical: wrong size/rating; missing schedule/ambiguous record; wrong branch/end/angle. General: no match retains suggestions without dimensions; exact match remains stable and cache updates on data replacement. Runtime and cross-view tests pending.
## 5. Stage log
Stage 1 recorded before production code. Stage 2: open draft, rename report. Stage 3: implement and test first slice. Stage 4: PCD source integration. No merge.

Stage 2: draft PR #30 established; work report renamed to agents/PR30_workreport.md.

### Stage 3 — CAT-01A
Production revision f45779eed3d18d51266729ea09c81a988b0746fb. New test suite tests/engineering-cat01-resolver.smoke.mjs runs actual application store, 27 existing seed rows (not current upstream PCD validation). 27 positive exact identities, 27 negative sizes, 6 other incompatible keys, 3 ambiguity/incomplete/contradiction, 1 stale/manual override, 1 cache replacement = 65/65. Existing runtime workflow run 48478798198 job 148920890478: 388/388 engineering cumulative; 62/62 geometry batch; independent DXF roundtrip step succeeded. Phase Gates, Pages packaging and CAD contract checks completed successfully at code revision; browser job 148920890788 in progress at last check. No D: access from chat container and git network resolution unavailable locally; remote Windows job used. No claims of current PCD integration, full browser completion or geometry export fidelity. Source links: https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48478798198/job/148920890478 and https://github.com/reallakshman19/PipeComponentData/tree/85e2c1ae0c49703ebbe3e23ae42942852d24ba7d.
Next CAT-01B: pinned 9-family snapshot, reconcile 13,022 vs 10,780 index, unit-aware identity, exact source and consumer mapping. CAT-02: shared inspector, double-click and context menu with native CAD handling; 48 browser cases. No merge.

### Stage 4 — CAT-01B, verified source integration
Pinned upstream 85e2c1ae0c49703ebbe3e23ae42942852d24ba7d, source generated in CI/Pages by tools/sync-pcd-catalogue.mjs. Local developers: clone upstream into .pcd-upstream, check out exact pin, run node tools/sync-pcd-catalogue.mjs .pcd-upstream. Nine family packs, lazy loading and source hashes; no manually maintained duplicate engineering table. Counts PIPE 489, VALVE 974, FLANGE 898, FITTING 6165, GASKET 675, LINE_BLANK 442, SUPPORT 2, REDUCER 3208, OLET 169. Public index 10,780 entries / 8,959 unique / 1,821 duplicates; intersection 8,958; runtime-only 4,064; public-only GASKET|RTJ|UNKNOWN|UNKNOWN|RTJ. Initial test 73/74 failed raw-versus-unique assertion; fixed actual set reconciliation, no source rows removed. Runtime job 148928901801 at 0e533178552a14c121e16e8d692af81d849f588b: 74/74 source + 388/388 engineering + 62/62 geometry. Windows job 148928901387, actual D-drive Chromium step succeeded. All four workflows completed successfully at that revision. Evidence https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48481180343 .
Critical falsifiers verified: wrong DN cannot resolve (60 sampled rows + pipe); explicit NPS/DN matches same record; partial source retains unknown wall/mass. General falsifiers: snapshot counts/identity/hash for 9 families; no unloaded fallback and stale source cleared while manual dimensions retained. Latest import tests additionally exercise preserved dimensions/ports and existing revision. Source adapter uses upstream canonical records and downstream strict resolver rather than directly invoking older public lookup facade. No claim that all nine families are geometrically modelled: six supported insertion component types, other records browse-only. No code changes to upstream database.
### Stage 5 — CAT-02 implemented
Shared compact inspector with direct class/material/insulation/tag-note, existing route command and undo pathway, collapsible advanced properties/connections, project material and property definitions grouped. Piping single/double/right click uses real hit picking; native CAD nontext double click and Properties context entry use existing inspector; text editing preserved. Catalogue source modal family/type/size/text filters, source inspection and insertion. No fabricated grade library, no claim of smart alias ranking or live preview/replacement yet. Added 48 repeated click/double/right scenarios on two authored pipes in both 2D and 3D plus right-drag, scoped edit/undo, nine-family browse and source valve insertion = 60 planned cases. Latest code e332b60a693f9e5d360331aea7e0ed9679b194b9, exact run 48481731278; expanded source step passed, new browser matrix pending at observation. https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48481731278 . Browser case count is planned, not pass count. No merge.
Next 1: verify CAT-02 exact-head browser matrix and fix actual defects, then CAT-03 context-aware insertion/replacement: 6 supported component types, 30 geometry/port compatibility scenarios, search alias/index mapping. Prefer existing route transactions over new engine. Next 2: CAT-04 exchange/ownership: PCF/UXML/DXF/GLB 4 format paths, 24 roundtrip comparisons across 6 component types. Prefer shared source provenance and existing exporters over independent geometry reconstruction. Owner approval required for merge.

### Stage 5 follow-up — actual failed browser falsifier
At e332b60 runtime job 148930716688 passed 76/76 source, 388/388 engineering, 62/62 geometry; both added CEG import tests passed. Browser job 148930716320 passed existing full application selection/undo/redo/delete and join span before new CAT-02 suite timed out at its first click. No CAT02_CASE pass reported. Root-cause candidate: test projected raw piping coordinates, unlike existing renderer test using toThree. Corrected test at 054bf7b2e96768c8673b84232ff07314b95c7991 to use production transform, update matrices and assert real renderer hit before actual clicks; failed case logs now named. Fresh runtime run 48482127665 pending. Source tests validated; CAT-02 not validated yet. Evidence https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48481731278/job/148930716320 and https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48482127665 .

### Stage 6 — CAT-03 initial findings and intent (before implementation)
Owner instruction: ok next. Reconciled previous exact corrected run 48482127665, Windows job 148932030525: all 60 CAT02_CASE passed; report-only descendant 09646cd all four workflows success. Browser scope is two pipes in 2D/3D, nine catalogue families and actual valve insert. New findings: ISS-018 insertion preview currently draws fixed cross rather than actual port geometry; ISS-019 catalogue filters text fragments but no synonym or route compatibility rank; ISS-020 manual fitting replacement already preserves ports but no catalogue record entry; RISK-021 source identity can survive an incompatible changed host or manual dimensions unless explicitly differentiated; RISK-022 preview must not mutate model or rerun whole scene. Plan: indexed discovery and exact row selection remain separate, reuse captureRouteCommand/RoutePreparationClient and routeAttachmentToComponent for read-only port preview, source replacement through REPLACE_PIPE_FITTING. Preserve manual workflow and warnings, no new product gates. 30 geometry/compatibility cases plus real browser paths; elbow remains distinct from straight pipe attachment, use existing route corner tools, no fabricated elbow connections. Do not merge.

### Stage 6 — implementation and evidence
CAT-02 corrected prior Windows run 48482127665 job 148932030525: 60/60 passed. Descendant 09646cd all 4 workflows successful. CAT-03 implements indexed discovery aliases and selected-context ranking, distinct from exact authority; preview uses existing route preparation worker with captureRouteCommand and production routeAttachmentToComponent. Rendered preview depicts actual run/branch port lines and markers, not full solid. Source replacement uses existing REPLACE_PIPE_FITTING with physical ports retained; nominal incompatibility advisory, old mass/dimension/source fields cleared. Nominal mismatch on host is retained as an unresolved attached record without cutting pipe; manual workflow remains. Catalogue source revision and explicit manual override metadata propagated. Elbow connected corner preview still pending; existing Auto Bend remains; support preview is station/anchor only. Five source families tested for placement; four for replacement. No claim six connected types fully supported.
Actual runtime run 48484251498 job 148939090586: 76 source tests + 30 actual-source placement/replacement tests passed, one discovery assertion failed (106/107 overall). 25 insertions: valve/flange/tee/reducer/support, five each; 5 replacements. Critical falsifiers: source nominal mismatch leaves host uncut, independent hand-coordinate run/branch lengths agree with actual committed geometry, replacement removes prior physical data and preserves existing ports. General falsifiers: preview leaves model unchanged and matches committed geometry; undo restores original model. All passed within 30-case scope. Alias failure: substring WN matched other identities such as UNKNOWN; corrected abbreviation/numeric token matching at 0ebc54cca0a1a9addf825cb875ce44ddd508d4fc. Fresh run 48484353179 runtime completed successfully at observation; added browser source replacement and preview checks (61 total cases), actual completion not yet verified. Evidence https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48484251498/job/148939090586 and https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48484353179 .
Next: CAT-04 PCF/UXML/DXF/GLB 24 round trips across 6 types; CAT-05 scale 10k/50k/100k model entities; CAT-06 reconcile missing connected elbow preview and source-grade material integration, separately scoped. Preserve prior architecture. No merge.

Stage 6 corrected runtime: at 0ebc54cca0a1a9addf825cb875ce44ddd508d4fc, job 148939438224 passed 107/107 source/placement/discovery, 388/388 engineering and 62/62 solid geometry (557/557). Browser job 148939438613 still running at observation. https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48484353179/job/148939438224 .
