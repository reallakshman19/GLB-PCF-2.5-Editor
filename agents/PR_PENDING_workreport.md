# CAT-01 catalogue consolidation — Stage 1
## 0. PR Mission Control
| Item | Current |
|---|---|
| Mission | Contextual catalogue, exact dimension authority and shared designer inspector |
| Source task | Owner approved R01 audit: https://docs.google.com/document/d/1ygiRQ-dNYbUB9i23UV6l-Ft_f8DZJCTTKhlLUPlKzGw/edit |
| PR | Pending |
| Branch | work/cat01-catalogue-consolidation |
| Base | c9b00209fa5c6def49bc827462076b1d564527fa |
| Current HEAD | Base prior to report commit |
| PR status | Not opened |
| Current stage | 1 — initial findings |
| Last completed stage | Targeted audit |
| Engineering status | Investigating |
| Exact next action | Separate ranked discovery from exact dimension resolution, preserve manual workflow |
### Handover in 60 seconds
Master DB ranks incompatible records and returns resolved dimensions; HUD has partial safeguards but Auto Bend/Tee forwards the result. Existing CEG exact lookup defaults to old PHASE4 data. Start by removing unsafe authority without deleting discovery; next connect current PCD normalized catalogue. No merge without approval.
## 1. Mission and Engineering Intent
Protect correct component physical sizes and connections while reducing designer interactions. Reuse route commands and geometry. No fabricated dimensions, no new workflow gates, no mocks, no unconfigurable defaults. Unknown dimensions remain unresolved and manually editable with warnings. Scope CAT-01; UI inspector/context menu CAT-02 follows. 
## 2. Mission Status
| Work item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Exact resolution | P0 | INVESTIGATING | 1 | data/masterdb-resolver.js |
| PCD catalogue integration | P0 | NOT_STARTED | 1 | domains/piping/pipe-data-enrichment.js |
| UI context and inspector | P1 | DEFERRED | 1 | CAT-02 |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | defect | P0 | ACCEPTED | incompatible ranked record authoritative | Yes |
| ISS-002 | defect | P0 | INVESTIGATING | old PHASE4 data default | Yes |
| ISS-003 | defect | P0 | INVESTIGATING | separate resolution paths | Yes |
| ISS-004 | usability | P1 | DEFERRED | schema exposed in routine workflow | CAT-02 |
| ISS-005 | usability | P1 | DEFERRED | project material registry requires manual identity | CAT-02 |
| ISS-006 | usability | P1 | DEFERRED | context menu lacks shared properties | CAT-02 |
| RISK-007 | risk | P0 | ACCEPTED | Auto Bend/Tee call site forwards resolved record | Yes |
| RISK-008 | risk | P0 | INVESTIGATING | nominal size unit identity and incomplete query ambiguity | Yes |
| DEC-001 | decision | P0 | ACCEPTED | ranked alternatives separate from exact authority; manual path remains | Yes |
## 4. Planned falsifiers
Critical: wrong size/rating; missing schedule/ambiguous record; wrong branch/end/angle. General: no match retains suggestions without dimensions; exact match remains stable and cache updates on data replacement. Runtime and cross-view tests pending.
## 5. Stage log
Stage 1 recorded before production code. Stage 2: open draft, rename report. Stage 3: implement and test first slice. Stage 4: PCD source integration. No merge.
