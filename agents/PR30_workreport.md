# CAT-01 catalogue consolidation — Stages 1–2
## 0. PR Mission Control
| Item | Current |
|---|---|
| Mission | Contextual catalogue, exact dimension authority and shared designer inspector |
| Source task | Owner approved R01 audit: https://docs.google.com/document/d/1ygiRQ-dNYbUB9i23UV6l-Ft_f8DZJCTTKhlLUPlKzGw/edit |
| PR | #30 |
| Branch | work/cat01-catalogue-consolidation |
| Base | c9b00209fa5c6def49bc827462076b1d564527fa |
| Current HEAD | f45779eed3d18d51266729ea09c81a988b0746fb (tested production revision; report commit follows) |
| PR status | Draft OPEN |
| Current stage | 3 — CAT-01A runtime verified, browser pending |
| Last completed stage | 2 — draft and report rename |
| Engineering status | CAT-01A implemented; CAT-01B not started |
| Exact next action | Verify exact-head browser job, then connect pinned PCD packs and unify lookup consumers |
### Handover in 60 seconds
CAT-01A exact authority and manual-preserving suggestions implemented; 65 catalogue cases and 388 cumulative engineering tests, 62 solid geometry tests passed. Windows D-drive browser job pending at observation. Current legacy data and CEG PHASE4 remain; highest risk is mixed nominal-size units and upstream row ambiguity. Next: CAT-01B versioned PCD data and consumer mapping, then CAT-02 contextual inspector. No merge without approval.
## 1. Mission and Engineering Intent
Protect correct component physical sizes and connections while reducing designer interactions. Reuse route commands and geometry. No fabricated dimensions, no new workflow gates, no mocks, no unconfigurable defaults. Unknown dimensions remain unresolved and manually editable with warnings. Scope CAT-01; UI inspector/context menu CAT-02 follows. 
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Exact resolution | P0 | VALIDATED | 3 | 65/65 catalogue tests, runtime job 148920890478 |
| PCD catalogue integration | P0 | NOT_STARTED | 4 | 9-family upstream manifest inspected; integration pending |
| UI context and inspector | P1 | DEFERRED | 1 | CAT-02 |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | VALIDATED | incompatible ranked record removed as dimension authority | Yes |
| ISS-002 | defect | P0 | INVESTIGATING | old PHASE4 data default | Yes |
| ISS-003 | defect | P0 | INVESTIGATING | separate resolution paths | Yes |
| ISS-004 | usability | P1 | DEFERRED | schema exposed in routine workflow | CAT-02 |
| ISS-005 | usability | P1 | DEFERRED | project material registry requires manual identity | CAT-02 |
| ISS-006 | usability | P1 | DEFERRED | context menu lacks shared properties | CAT-02 |
| RISK-007 | risk | P0 | IMPLEMENTED | resolver supplies no incompatible record; downstream manual geometry still needs end-to-end verification | Yes |
| RISK-008 | risk | P0 | INVESTIGATING | nominal size unit identity and incomplete query ambiguity | Yes |
| DEC-001 | decision | P0 | VALIDATED | ranked alternatives separate from exact authority; manual path remains | Yes |
| ISS-009 | defect | P1 | ACCEPTED | masterdb record contract drops some normalized flange/valve geometry fields | CAT-01B |
| RISK-010 | risk | P0 | INVESTIGATING | upstream public exact index 10,780 entries differs from PipeTools 13,022 manifest rows; verify canonical precedence and ambiguity | CAT-01B |
| RISK-011 | risk | P0 | ACCEPTED | old CEG derives default WN/RF without explicit identity | CAT-01B |
| ISS-012 | defect | P1 | IMPLEMENTED | custom catalogue add initialized arbitrary size and zero mass/dimensions; now blank | Yes |
## 4. Planned falsifiers
Critical: wrong size/rating; missing schedule/ambiguous record; wrong branch/end/angle. General: no match retains suggestions without dimensions; exact match remains stable and cache updates on data replacement. Runtime and cross-view tests pending.
## 5. Stage log
Stage 1 recorded before production code. Stage 2: open draft, rename report. Stage 3: implement and test first slice. Stage 4: PCD source integration. No merge.

Stage 2: draft PR #30 established; work report renamed to agents/PR30_workreport.md.

### Stage 3 — CAT-01A
Production revision f45779eed3d18d51266729ea09c81a988b0746fb. New test suite tests/engineering-cat01-resolver.smoke.mjs runs actual application store, 27 existing seed rows (not current upstream PCD validation). 27 positive exact identities, 27 negative sizes, 6 other incompatible keys, 3 ambiguity/incomplete/contradiction, 1 stale/manual override, 1 cache replacement = 65/65. Existing runtime workflow run 48478798198 job 148920890478: 388/388 engineering cumulative; 62/62 geometry batch; independent DXF roundtrip step succeeded. Phase Gates, Pages packaging and CAD contract checks completed successfully at code revision; browser job 148920890788 in progress at last check. No D: access from chat container and git network resolution unavailable locally; remote Windows job used. No claims of current PCD integration, full browser completion or geometry export fidelity. Source links: https://github.com/reallakshman19/GLB-PCF-2.5-Editor/actions/runs/48478798198/job/148920890478 and https://github.com/reallakshman19/PipeComponentData/tree/85e2c1ae0c49703ebbe3e23ae42942852d24ba7d.
Next CAT-01B: pinned 9-family snapshot, reconcile 13,022 vs 10,780 index, unit-aware identity, exact source and consumer mapping. CAT-02: shared inspector, double-click and context menu with native CAD handling; 48 browser cases. No merge.
