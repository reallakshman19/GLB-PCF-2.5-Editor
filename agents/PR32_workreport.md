# UXML-R02 — Main reconciliation and actual tool verification
## 0. PR Mission Control
| Item | Current |
|---|---|
| Mission | Preserve editable UXML roundtrip and UI fixes on current Main |
| Source | Owner U01–U05, Tranches 25–28 and CSS audit |
| PR | 32; follow-up to merged PR31 |
| Branch | work/uxml-r02-main-reconciliation |
| Base | 289043d861b729358d5f34ee47a730863b7ec931 |
| Current HEAD | Stage 2 candidate carrying this report |
| PR status | Draft OPEN, no merge |
| Current stage | 2 — draft PR32 opened; integrated verification |
| Last completed stage | Prior 72577651 runtime and Windows passed |
| Engineering status | Prior candidate validated; combined tree pending CI |
| Exact next action | Run current visual, toolbar-scale, mixed canvas and receiver regression |

### Handover in 60 seconds
PR31 closed/merged 08:10:01Z into previous catalogue branch at f3e97531, but Main 289043d8 does not contain editable UXML import. Prior branch 790e945b includes sparse history and CSS changes outside merged snapshot. Three-way tree reconciliation against 928ad25b: 117 changed source paths carried, six Main-only paths preserved, one overlap contact panel combined. No automated merge. Prior exact 72577651 runtime 1112/1112, 24 hosted/standalone signed cases, 48 reopens; Windows 360/360, 6 journeys, 3 recovery, PCF/DXF/UXML worker semantic parity. Need actual 36 visual cases, toolbar and GC, exact new integrated results. 

## 1. Mission and Engineering Intent
Keep same DXF canvas authoritative, preserve native topology/identity/process/host metadata, preserve latest Main contact volume uncertainty and bounds, use existing workbench theme. No separate modeller or fabricated data; no merge without owner approval. 
## 2. Mission Status
| Work Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Main reconciliation | P0 | IMPLEMENTED | 1 | exact tree comparison |
| UI audit | P0 | IN_PROGRESS | 1 | previous source changes; real dialog audit pending |
| Industrial responsiveness | P0 | VALIDATED | prior 25 | 360/360 previous; latest sparse/GC verification pending |
| Native interoperability | P1 | VALIDATED | prior 25 | 24/48 cases; six journeys; receiver tests; exact combined head pending |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | IMPLEMENTED | UXML work stranded after stacked merge | yes |
| ISS-002 | Defect | P0 | IMPLEMENTED | CSS dialog audit previously left settings details closed | yes |
| RISK-001 | Risk | P0 | INVESTIGATING | combined tree not yet executed | yes |
| RISK-002 | Risk | P1 | INVESTIGATING | retained renderer heap, measure post-GC | yes |
| QST-001 | Question | P1 | IN_PROGRESS | LFEA advanced host and restraint consumer limitations | yes |
Historical PR31 workreport retained verbatim. No claim of visual acceptance, customer model or solver certification.

Stage 2: created draft PR32 https://github.com/reallakshman19/GLB-PCF-2.5-Editor/pull/32 ; pending report renamed. No merge. Prior PR31 immutable historical report kept.
