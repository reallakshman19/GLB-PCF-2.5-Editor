# Equipment 3D — independent authoring navigation
## 0. PR Mission Control
| Item | Current |
|---|---|
| Mission | Create and edit equipment on blank canvas, export native LAFEA geometry |
| Source | Owner request after shell/nozzle hidden under pipe terminal |
| PR | 33 |
| Branch | work/equipment-3d-authoring |
| Base | 86d4280c40496f021eef99fec60b7a2ee122e7a3 |
| Current HEAD | Candidate carrying this report |
| PR status | Draft OPEN |
| Current stage | 3 — shell-local radial placement and operational refinement |
| Last completed stage | Source audit |
| Engineering status | Implemented, integrated browser test pending |
| Exact next action | Verify blank canvas shell/nozzle, edit, export and recovery |
### Handover in 60 seconds
PR32 already merged before task; branch from exact Main, do not edit old branch. New Equipment 3D toolbar button activates same engineering workspace and solid 3D. Dedicated modeless panel shell/nozzle/edit, host selection, fit and LAFEA export; reuses existing authoring/geometry/command engine and physical editor; legacy terminal shortcut remains. Project replacement protection now includes shell-only models. Actual browser journey authored, not executed yet. Existing open cylinder limitation unchanged.
## 1. Mission and Engineering Intent
Independent shell geometry without a fictitious pipe; preserve real XYZ OD/wall, nozzle joint identity and source geometry for local stress. Use shared theme, shared project/history/export. No second kernel, no inferred heads/welds, no engineering dimension defaults.
## 2. Mission Status
| Work Item | Priority | Status | Stage | Evidence |
|---|---|---|---|---|
| Independent toolbar path | P0 | IMPLEMENTED | 1 | code |
| Host selection/edit/export | P0 | IMPLEMENTED | 1 | code |
| Actual browser regression | P0 | IN_PROGRESS | 1 | authored journey |
## 3. Engineering Item Register
| ID | Type | Priority | Status | Summary | Current PR? |
|---|---|---|---|---|---|
| ISS-001 | Defect | P0 | IMPLEMENTED | shell creation requires pipe inspector | yes |
| ISS-002 | Defect | P0 | IMPLEMENTED | shell-only replacement lacked confirm | yes |
| DEC-001 | Decision | P0 | IMPLEMENTED | shared modeless equipment panel, same command engine | yes |
| RISK-001 | Risk | P1 | INVESTIGATING | browser execution not yet observed | yes |
| IMP-001 | Improvement | P1 | DEFERRED | additional host shapes beyond cylinder, separate engineering work | no |
No merge.
Stage 2: PR33 opened. Executed structural readback: 5/5; parsed JS modules 5/5 (imports stripped for syntax only). Actual browser and geometry integration results not yet available. No full task completion claimed.

E02–E04 grouped continuation: a606cfb5 CAD/Phase/deployment build passed; shared third runtime suite still failing as inherited, exact logs 404 while active; Windows log likewise unavailable. No first browser pass claimed. Production adds explicit radial station/azimuth/projection mode with deterministic shell-normal world frame (no dimensional defaults), retains XYZ/inclined input, prevents duplicate create clicks, invalidates obsolete form callbacks and refreshes edited equipment after external changes. Five numerical falsifiers authored, three actual UI configurations and four viewport/theme cases, downloaded JSON bytes feed three native LAFEA browser imports with exact save/reopen and positive solid volumes. Existing receiver checks preserved. Current integrated tests pending. No merge.
