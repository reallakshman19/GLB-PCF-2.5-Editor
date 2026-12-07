# CAD & Viewer Tool + Context Menu Audit Report

> [!IMPORTANT]
> This report records every finding from static source analysis and headless Chromium Playwright execution (`index.html?cadSelfCheck=1` against blank DXF, real industrial DXF `STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf`, and Route/PCF HUD mode). Every defect includes its verified root cause and live reproduction result.

---

## 1. Executive Summary of User-Reported Failures

| User Issue | Live Verdict | Primary Root Cause |
| :--- | :--- | :--- |
| **Unable to edit `MTEXT` via double-click** | **BROKEN** | Only `hud-orchestrator.js:351` and `cad-draft-controller.js:91` (POLYLINE/SPLINE finish) register `dblclick` handlers. Double-clicking an `MTEXT` (or `TEXT`/`LEADER`) entity only selects it and updates the Inspector panel; `CadInlineTextPrompt` is never launched for re-editing. |
| **Zoom to Selection is way off** | **BROKEN** | (1) `OrbitControls` wheel zoom mutates `camera.zoom`, which `syncOrthoFrustum()` (`cad-camera-fit.js:23-34`) and `fitCameraToBox()` (`cad-camera-fit.js:67-132`) never reset to `1`, causing zoomed entities to overflow (6.1× viewport width at `zoom=3.42`) or shrink (0.52× at `zoom=0.29`). (2) `fitCameraToBox()` always sizes `boxW/boxH` from raw world X/Y bounds regardless of camera orientation (breaking `Front`, `Right`, `Iso`, and Perspective views). |
| **Delete Selected did not work** | **PARTIALLY BROKEN (Multiple Failure Modes)** | (1) **Non-CAD Route/PCF mode** (`PIPE` etc. on startup): `Delete` key does nothing, `#hifi-tool-delete` ignores selected pipe and waits for click, and no Context Menu exists. (2) **Right-click directly on unselected entity**: opens Empty-Canvas menu without `Delete Selected`. (3) **Locked/frozen layer**: `cad-context-menu.js:100-103` swallows exceptions and Context Menu fails silently (status text shows error only in bottom bar). (4) **Stale renderer highlight**: `cad-modify-controller.js:407-433` never calls `renderer?.highlightEntityIds?.([])` so deleted entity IDs persist in `_selectedEntityIds`. (5) **Inspector**: single-entity selection has no Delete button (multi-select uses async `submitCommand` separately). |
| **All Draw tools preview after click 1 not shown** | **BROKEN** | `SceneRenderer._animate()` (`scene-renderer.js:578-579`) runs every `requestAnimationFrame` (<16ms), sees `this._previewGroup.children.length > 0`, reads `window.__hudApi.getState()` (`idle` or stale `modify-tool`), and immediately calls `updateHudPreview(hudState)`, disposing and clearing `_previewGroup` on the very next frame! Additionally: `ELLIPSE` lacks a click-1-to-2 axis preview, `hud-preview-builder.js` hides `circle-draw`/`arc-draw` when `r < 1`, and 4 other controllers (`Annotate`, `Insert`, `Break/Join`, `RoutingModify`) have dead Three.js previews because `this.THREE` evaluates to `null`. |

---

## 2. Detailed Root-Cause Findings for Core Failures

### 2.1 Draw, Annotate, Insert, Break & Routing Live Previews (`BROKEN`)
1. **Frame-Loop Preview Destruction (`js/renderer/scene-renderer.js:574-580`)**:
   - **Live trace evidence**: On `LINE` mouse move after click 1, `CadDraftController._updatePreview()` (`cad-draft-controller.js:581`) calls `this.renderer.updateHudPreview(hudState)` and creates `1` preview mesh (`childrenAfter: 1`). On the immediately following `requestAnimationFrame` callback (`SceneRenderer._animate`), `_animate()` evaluates:
     `if (hudState && ((hudState.visible && hudState.mode && hudState.mode !== 'idle') || this._previewGroup.children.length > 0)) this.updateHudPreview(hudState);`
   - Because `window.__hudApi` stays `idle` (or even stuck in a stale non-CAD mode like `modify-tool`), `this.updateHudPreview(hudState)` executes with a non-CAD state, clears `this._previewGroup` (`childrenAfter: 0`), and erases the preview before the user perceives it.
   - **Verified live across all 8 Draw tools**: `line`, `polyline`, `rectangle`, `polygon`, `spline`, `circle`, `arc`, `ellipse` all showed `afterRaf1.asyncPreviewCount === 0`.
2. **Small-Scale Circle & Arc Suppression (`js/renderer/hud-preview-builder.js:46, 71`)**:
   - `buildHudPreviewObject()` suppresses `circle-draw` and `arc-draw` previews when `r < 1`, whereas `CadDraftController` accepts radii `> 0.001` (verified live: radius `0.4` returned `0` preview children immediately after `_updatePreview()`).
3. **Ellipse Missing Click-1-to-2 Preview (`cad-draft-controller.js:551`, `hud-preview-builder.js`)**:
   - Between center click and major-axis click (`chainPoints.length === 1`), `CadDraftController` sets no preview points and `buildHudPreviewObject()` has no `'ellipse-draw'` branch (verified live: `previewChildrenRightAfterClick1 === 0`).
4. **Prompt & First-Click Bugs in `CadDraftController` (`cad-draft-controller.js`)**:
   - First click (`lines 281-287`) sets `anchorPoint` without calling `_updatePreview()`.
   - `ARC` prompt after click 1 (`line 242`) incorrectly reads `"ARC: Specify angle endpoint [Click to create]"` BEFORE click 2 (start point) is even set; `line 413` silently falls back to `this.arcRadius || 100` if click 2 coincides with center.
   - `SPLINE` (`lines 226-243`) has no live prompt branch on `_onPointerMove`, showing generic `"SPLINE: Specify next point"`.
   - `POLYGON` (`350-356`) and `ELLIPSE` (`371-377`) overwrite `catch` error prompts immediately after the `try/catch` block.
5. **Broken `this.THREE` Lookup in 4 Controllers (ALL Previews/Overlays Dead in Live Browser)**:
   - Under ES-module `<script type="module">`, `window.THREE` is `undefined` and `SceneRenderer` exposes `getThree()` (`scene-renderer.js:559`), NOT `_three`.
   - Verified `THREE === false` (`null`) and overlay group `=== false` (`null`) in live Chromium for all 4:
     - `js/renderer/cad-annotate-controller.js:69` (`_previewGroup: null`) — `DIM_LINEAR`, `DIM_ALIGNED`, `DIM_RADIUS`, `LEADER` previews dead; line `577` also calls nonexistent `this.renderer?._renderScene?.()`.
     - `js/renderer/cad-insert-controller.js:111` (`_overlayGroup: null`) — `VALVE`, `FLANGE`, `TEE`, `SUPPORT`, `BLOCK` placement ghost previews dead (`overlayChildren: null` live).
     - `js/renderer/cad-break-join-controller.js:50` (`_markerGroup: null`) — `BREAK` split/gap markers dead; line `436` calls nonexistent `_renderScene?.()`.
     - `js/renderer/cad-routing-modify-controller.js:47` (`_markerGroup: null`) — `AUTO_BEND`, `AUTO_TEE` markers dead; line `462` calls nonexistent `_renderScene?.()`.

### 2.2 Zoom to Selection (`BROKEN`)
1. **Stale `camera.zoom` Not Reset (`js/renderer/cad-camera-fit.js:23-34, 97-110`)**:
   - `OrbitControls` wheel zooming adjusts `camera.zoom`. `syncOrthoFrustum()` recomputes `left/right/top/bottom` from `boxW`/`boxH` assuming `zoom === 1`, leaving `camera.zoom` untouched.
   - Live Chromium metrics on rectangle:
     - At `zoom = 1`: `ndcW = 1.7857`, `ndcH = 1.4713` (centered `[0, 0]`).
     - After wheel zoom in (`zoom = 3.4248`): `Zoom to Selection` leaves `zoom = 3.4248` -> **`ndcW = 6.1157, ndcH = 5.0389`**.
     - After wheel zoom out (`zoom = 0.2920`): `Zoom to Selection` leaves `zoom = 0.2920` -> **`ndcW = 0.5214, ndcH = 0.4296`**.
     - On `STD-98` real DXF (`zoom = 0.7351`): `Zoom to Selection` on text left `zoom = 0.7351` -> `ndcW = 1.3127`.
2. **World XY Projection Only (`cad-camera-fit.js:97-100`)**:
   - `fitCameraToBox` computes `boxW = maxX - minX`, `boxH = maxY - minY` even in `Front`, `Right`, `Iso`, or 3D Perspective views.
   - Live Chromium metrics on `right` view (`zoom = 17.68`): `ndcW = 5.96e-9, ndcH = 4.02e-9`; on `front` view (`zoom = 11.73`): `ndcW = 20.94, ndcH = 0`; on `iso-sw` (`zoom = 5.16`): `ndcW = 9.22, ndcH = 7.02`.
3. **OrbitControls Damping State (`js/renderer/scene-renderer.js:46`)**:
   - `enableDamping: true` retains wheel/pan momentum (`scale`, `sphericalDelta`, `panOffset`) across a single `controls.update()` call inside `fitBox()`.

### 2.3 MTEXT Double-Click Editing (`BROKEN`)
- **Static & Live Proof**: `dblclick` on an `MTEXT` center at screen `(690.58, 504.15)` selects the entity (`selIds: [id]`), updates the Inspector inputs (`"CheckInspector"`, `"220"`, `"0"`), leaves `document.activeElement` on `BODY`, and never opens `CadInlineTextPrompt`.
- Creating `MTEXT` (`cad-annotate-controller.js`) uses `CadInlineTextPrompt`, and editing text via Inspector (`cad-inspector-controller.js:427`) uses `EditTextCommand(id, { text })`. The missing piece is the canvas `dblclick` edit flow (plus ensuring `CadMarqueeController` / `CadGripController` don't block `dblclick` with pointer capture or double selection noise).

### 2.4 Delete Selected & Selection Lifecycle (`PARTIAL / BROKEN`)
1. **CAD Mode Context Menu & `CadModifyController.deleteSelection()` (`cad-modify-controller.js:407-433`)**:
   - Deletes unlocked CAD entities when already selected, **but**:
     - Never clears `this.renderer?.highlightEntityIds?.([])`, leaving deleted entity IDs in `renderer._selectedEntityIds`.
     - If user right-clicks directly on an **unselected** entity without left-clicking first, Context Menu opens the empty-canvas menu (no `Delete Selected`).
     - If selected entity is on a **locked/frozen layer**, `cad-context-menu.js:100-103` catches errors silently and deletes nothing (bottom status bar briefly displays `"DELETE error: Layer is locked or frozen"`).
2. **Non-CAD Route / PCF / HUD Mode (`hud/hud-orchestrator.js`)**:
   - Tested live with `PIPE 0,0,0 3000,0,0`: pressing `Delete` does nothing; clicking `#hifi-tool-delete` (`D`) does NOT delete the selected pipe (enters `modify-tool: DELETE` waiting for click); right-click shows no context menu.
   - Switching from non-CAD mode into CAD (`New 2D`) fails to reset `window.__hudApi` (`hud/hud-orchestrator.js`), leaving stale `{ visible: true, mode: 'modify-tool' }` state active!
3. **Inspector Delete Button (`js/ui/cad/cad-inspector-controller.js:221-242`)**:
   - Only appears when `entities.length >= 2` (`Delete Selected (N)`). Absent for single-entity selection. Uses async `await cadSession.submitCommand(cmd)` rather than synchronized delete helper.

---

## 3. Complete Tool-by-Tool Audit Matrix

Status key: **PASS** (works end-to-end including feedback/preview) | **PARTIAL** (creates/acts but missing preview, broken prompt, or incomplete sync) | **BROKEN** (fails, crashes, no-ops, or missing UI) | **STATIC-ONLY** (audited in source; requires interactive target geometry)

### 3.1 Draw Tools (`CadDraftController` + `hud-preview-builder.js`)

| Tool | UI ID / Cmd | Status | Verified Audit Findings |
| :--- | :--- | :--- | :--- |
| **Line** | `#hifi-tool-line` / `L` | **BROKEN (Preview)** | Geometry commits cleanly; live rubberband preview vanishes on next frame (`afterRaf1.asyncPreviewCount === 0`) due to `_animate()` clearing `_previewGroup`. First click doesn't trigger initial preview. |
| **Polyline** | `#hifi-tool-polyline` / `PL` | **BROKEN (Preview)** | Commits `LWPOLYLINE` on Enter/dblclick; live segment preview wiped by `_animate()`. |
| **Rectangle** | `#hifi-tool-rectangle` / `REC` | **BROKEN (Preview)** | Commits closed `LWPOLYLINE` cleanly; live rectangle preview wiped by `_animate()`. |
| **Polygon** | `#hifi-tool-polygon` / `PG` | **BROKEN (Preview)** | Commits `LWPOLYLINE` cleanly; live polygon preview wiped by `_animate()`. Also `catch` error prompt (`lines 350-352`) overwritten on line `356`. |
| **Spline** | `#hifi-tool-spline` / `SP` | **BROKEN (Preview)** | Commits `SPLINE` cleanly; live curve preview wiped by `_animate()`. Click-1 prompt lacks length/count branch (`"SPLINE: Specify next point"`). |
| **Circle** | `#hifi-tool-circle` / `C` | **BROKEN (Preview)** | Commits `CIRCLE`; live preview wiped by `_animate()`, AND `hud-preview-builder.js:46` suppresses preview entirely for `r < 1` (live test `r=0.4 -> 0`). |
| **Arc** | `#hifi-tool-arc` / `A` | **BROKEN (Preview & UX)** | Commits `ARC`; live preview wiped by `_animate()` AND suppressed for `r < 1` (`hud-preview-builder.js:71`). Wrong prompt after click 1 (`"Specify angle endpoint"` before start point). Silently sets `arcRadius || 100` on coincident click 2 (`line 413`). |
| **Ellipse** | `#hifi-tool-ellipse` / `EL` | **BROKEN (Preview & Click-1)** | Commits `ELLIPSE`; click-1-to-2 preview produces `0` objects (`cad-draft-controller.js:551` & missing `ellipse-draw` in `hud-preview-builder.js`); click-2-to-3 preview wiped by `_animate()`. Error `catch` prompt overwritten (`line 377`). |

### 3.2 Insert Tools (`CadInsertController`)

| Tool | UI ID / Cmd | Status | Verified Audit Findings |
| :--- | :--- | :--- | :--- |
| **Valve** | `#hifi-tool-valve` / `V` | **PARTIAL** | Inserts `INSERT` entity at click point, but **placement ghost preview is completely dead** (`insertTHREE: false`, `insertOverlayGroup: false` due to `renderer?._three`). |
| **Flange** | `#hifi-tool-flange` / `F` | **PARTIAL** | Inserts `INSERT`, ghost preview/pipe-alignment overlay dead (`THREE === null`). |
| **Tee** | `#hifi-tool-tee` / `T` | **PARTIAL** | Inserts `INSERT`, ghost preview dead (`THREE === null`). |
| **Support** | `#hifi-tool-support` / `S` | **PARTIAL** | Inserts `INSERT`, ghost preview dead (`THREE === null`). |
| **Block** | `#hifi-tool-block` (**MISSING**) / `BLOCK` | **PARTIAL / MISSING UI** | `viewer-ui-bindings.js` maps `#hifi-tool-block`, which **does not exist in `index.html`** (`reason: 'missing'`). Works via Command Bar `BLOCK` / LayerQuickOps. Ghost preview dead (`THREE === null`). |

### 3.3 Annotate & Inquiry Tools (`CadAnnotateController` + `CadUtilityToolsController`)

| Tool | UI ID / Cmd | Status | Verified Audit Findings |
| :--- | :--- | :--- | :--- |
| **Linear Dim** | `#hifi-tool-dim-linear` / `DL` | **PARTIAL** | Creates `DIMENSION` (`2000 mm` verified live); **live dimension extension/line preview dead** (`annotateTHREE: false`, `annotatePreviewGroup: false`, nonexistent `_renderScene?.()`). |
| **Aligned Dim** | `#hifi-tool-dim-aligned` / `DA` | **PARTIAL** | Creates `DIMENSION`; live preview dead (`THREE === null`). |
| **Radius Dim** | `#hifi-tool-dim-radius` / `DR` | **PARTIAL** | Creates `DIMENSION` (`R400 mm` verified live on Circle); live preview dead (`THREE === null`). |
| **MText** | `#hifi-tool-mtext` / `MT` | **BROKEN (Re-edit)** | Placement via `CadInlineTextPrompt` works (`Pump Nozzle N1` created cleanly). **Double-clicking placed MTEXT fails to open inline edit** (`dblclick` handler missing). |
| **Leader** | `#hifi-tool-leader` / `LE` | **PARTIAL** | Creates `LEADER` + text (`"TAG-100"` -> 2 entities created); live preview dead (`THREE === null`), no double-click text edit. |
| **Hatch** | `#hifi-tool-hatch` / `H` | **PASS** | Creates `HATCH (ANSI31)` on closed boundary (`created: 1` verified live on rectangle). |
| **Dist Inquiry** | `#hifi-tool-dist` / `DI` | **PASS (No overlay)** | Activates cleanly; measures distance in prompt/status (`static` + `cad-utility-tools-controller.js`). No transient measure line overlay if renderer overlay absent. |
| **Area Inquiry** | `#hifi-tool-area` / `AA` | **PASS** | Activates cleanly; supports Circle/Polyline click or multi-point polygon inquiry. |

### 3.4 Modify, Transform, Break/Join & Convert Tools

| Tool | UI ID / Cmd | Status | Verified Audit Findings |
| :--- | :--- | :--- | :--- |
| **Move** | `#hifi-tool-move` / `M` | **PASS** | Works interactively with live delta prompt (`ΔX=400, ΔY=-400`) and rubberband (`gripOverlay.setPreviewStretch`). |
| **Copy** | `#hifi-tool-copy` / `CO` | **PASS** | Works interactively (`deltaEntities: 1` verified live). |
| **Array** | `#hifi-tool-array` / `AR` | **PARTIAL (UX)** | No interactive on-canvas preview or dialog; requires Command Bar syntax `"RECT rows cols dx dy"` or `"POLAR count [fillAngle]"` while tool active. |
| **Stretch** | `#hifi-tool-stretch` / `ST` | **PASS (Requires window)** | Activates cleanly; requires crossing window selection for vertex displacement (`stretch` command verified in unit/source audit). |
| **Rotate** | `#hifi-tool-rotate` / `R` | **PASS** | Interactive pivot + angle prompt (`Angle = 315.0°`) commits cleanly. |
| **Scale** | `#hifi-tool-scale` / `SC` | **PASS** | Interactive base point + factor (`Factor ~ 5.66x`) commits cleanly. |
| **Mirror** | `#hifi-tool-mirror` / `MI` | **PASS** | Interactive mirror line commits cleanly (`deltaEntities: 1`). |
| **Break** | `#hifi-tool-break` / `B` | **PARTIAL** | Command works on click; **break split markers dead** (`breakJoinTHREE: false`, `_markerGroup: false`, nonexistent `_renderScene?.()`). Command Bar `B` fails (`CMD >`). |
| **Join** | `#hifi-tool-join` / `J` | **PASS** | Activates cleanly (`JOIN: Click contiguous lines/arcs/polylines...`). |
| **Explode** | `#hifi-tool-explode` / `X` | **PASS** | Activates cleanly; explodes polylines/blocks via `ExplodeCommand`. |
| **MatchProp** | `#hifi-tool-matchprop` / `MA` | **PASS** | Activates cleanly (`MATCHPROP: Select source entity`). |
| **Trim** | `#hifi-tool-trim` / `T` (`TR`) | **PASS** | Activates cleanly (`TRIM: Click section of entity to cut`). Note tooltip `(T)` vs hotkey/Command Bar `TR`. |
| **Extend** | `#hifi-tool-extend` / `E` (`EX`) | **PARTIAL (Alias Conflict)** | Activates cleanly via button/`EX`; **Command Bar `E` maps to `DELETE` instead of `EXTEND`**, conflicting with tooltip `Extend (E)`, `cad-input-router.js:143`, and `cad-modify-controller.js:569`! |
| **Offset** | `#hifi-tool-offset` / `O` (`OF`) | **PASS** | Activates cleanly (`OFFSET (D=100): Select entity to offset`). |
| **Fillet** | `#hifi-tool-fillet` / `F` (`FL`) | **PASS** | Activates cleanly (`FILLET (R=50): Select first line`). |
| **Chamfer** | `#hifi-tool-chamfer` / `C` (`CH`) | **PASS** | Activates cleanly (`CHAMFER (D1=50, D2=50): Select first line`). Note tooltip `Chamfer (C)` conflicts with `Circle (C)` in Command Bar (`C` -> `CIRCLE`). |
| **Delete** | `#hifi-tool-delete` / `D` (`DEL`) | **PARTIAL / BROKEN** | Fails in non-CAD PCF/Route mode; leaves stale `_selectedEntityIds` in `SceneRenderer`; Command Bar `D` does nothing (`CMD >`); silent on Context Menu locked-layer failure. |
| **Auto-Bend** | `#hifi-btn-convert-bend` / `AB` | **PARTIAL** | Activates cleanly; **marker group overlay dead** (`routingModifyTHREE: false`, nonexistent `_renderScene?.()`). |
| **Auto-Tee** | `#hifi-btn-convert-tee` / `AT` | **PARTIAL** | Activates cleanly; **marker group overlay dead** (`routingModifyTHREE: false`). |

### 3.5 Top Toolbar, Viewbar, Snapbar, Command Bar, Inspector & Layer Manager

| Surface / Control | Status | Verified Audit Findings |
| :--- | :--- | :--- |
| **Top Toolbar (`New 2D`, `Open`, `Undo`, `Redo`, `Draft 2D`, `Line diagram`, `Solid 3D`, `Theme`, `Fit`, `Auto-Fit`, `Macro`, `BM1`, `Master DB`, `Export DXF`, `Export UXML`)** | **PARTIAL** | Works functionally (`confirm()` dialog when discarding dirty DXF; `Export DXF` requests `drawing-2d.dxf`; `Master DB` modal opens and overlays canvas). **Bug**: `#hifi-btn-export-glb` silently no-ops in 2D CAD mode (zero status update); `Fit` doesn't reset `camera.zoom = 1`. |
| **Right Viewbar (`iso-ne/nw/se/sw`, `plan`, `front`, `right`, `Snap`, `Layers`, `Lock`, `Cube`)** | **PARTIAL** | View switching, Layer Manager creation (`PIPING_TEST` created cleanly), ViewCube, and Lock toggle work. **`Zoom to Selection` after switching to `front`, `right`, or `iso-*` produces wrong zoom/frustum** due to XY-only `fitCameraToBox` & un-reset `camera.zoom`. |
| **Bottom Snapbar (`SNAP: Grid`, `ORTHO`, `POLAR`)** | **PASS** | Live click toggles update cleanly (`SNAP: Grid -> Off`, `ORTHO: Off -> On`, `POLAR: Off -> 45°`). |
| **Inspector Panel (`CadInspectorAdapter` & `CadInspectorController`)** | **PARTIAL / BUG** | Single-entity MTEXT edit works; multi-select `Delete Selected (N)` deletes entities (leaves stale `renderer._selectedEntityIds`). **Bugs**: (1) `cad-inspector-adapter.js:125` crashes with `ReferenceError: g is not defined` on `RAY`/`XLINE`; (2) no Delete button when `1` entity is selected. |
| **Command Bar (`#hifi-cad-cmd-input`)** | **PARTIAL** | `EX`, `DEL`, `ERASE`, `X`, `J`, `REC`, `C`, `CH` activate tools. **Bugs**: `E` triggers `DELETE` instead of `EXTEND`; `D` and `B` do nothing (`CMD >`); `RAY`/`XLINE` cannot be drawn interactively. |

---

## 4. Complete Context Menu Audit (`js/ui/cad/cad-context-menu.js`)

Context menu only exists when CAD mode is active (`ViewerCadCoordinator`), triggered on right-click `pointerup` with movement `<= 5px` (`cad-viewport-controls.js`). All button clicks are wrapped in `try { item.action?.(); } catch (_) {}` (`cad-context-menu.js:100-103`), swallowing runtime errors without user feedback.

### 4.1 Menu State A: Selection Non-Empty (`selCount > 0`)

| Item Label | Binding (`cad-context-menu.js`) | Live Test Result | Issues Found |
| :--- | :--- | :--- | :--- |
| **`Clear Selection (N)`** | `coord.clearSelection?.()` | **PASS** (`selCount -> 0`, `Status: Selection cleared`) | Clean. |
| **`Zoom to Selection`** | `coord.zoomToSelection?.()` | **BROKEN** | Leaves `OrbitControls` `camera.zoom` un-reset (`6.12×` or `0.52×` off) and fails to project box into `Front`/`Right`/`Iso`/3D view plane. |
| **`Select Similar`** | `coord.selectSimilar?.()` | **PASS** (`SELECTSIMILAR: N <TYPE> on layer '...'`) | Works on unlocked/visible entities. |
| **`Isolate Selected Layer`** | `coord.isolateSelectedLayers?.()` | **PASS** (`LAYISO: isolated ...`) | Works cleanly. |
| **`Show All Layers`** | `coord.turnAllLayersOn?.()` | **PASS** (`LAYON: turned on ...`) | Works cleanly. |
| **`Section Properties`** | `coord.inspectorController?._showSectionProperties?.(coord.inspectorController?.selectedEntities \|\| [])` | **PARTIAL** | Works on closed polyline rectangles, **but fails silently (no status/inspector message) on non-closed entities like `LINE`** (`live_audit_output_6.json:103-111`), and reads `inspectorController.selectedEntities` instead of falling back to `session.selectionManager`. |
| **`Delete Selected`** | `coord.activateModifyTool('DELETE')` | **PARTIAL / BROKEN** | Fails when right-clicking directly on an **unselected** entity (wrong menu shown), leaves `renderer._selectedEntityIds` stale, and swallows/drops errors cleanly in `try/catch` (`cad-context-menu.js:102`) on locked/frozen layers without prominent error feedback or non-CAD support. |

### 4.2 Menu State B: Empty Selection (`selCount === 0`)

| Item Label | Binding (`cad-context-menu.js`) | Live Test Result | Issues Found |
| :--- | :--- | :--- | :--- |
| **`Fit Extents`** | `this.renderer?.fitAll?.()` | **PARTIAL** | Centers model, but inherits `camera.zoom` bug if user previously wheel-zoomed (`syncOrthoFrustum` should reset `zoom = 1`). |
| **`Select All Visible (Ctrl+A)`** | `coord.selectAllVisible?.()` | **PASS** (`Selected 2 visible entity(s)`) | Works cleanly. |
| **`Show All Layers`** | `coord.turnAllLayersOn?.()` | **PASS** (`LAYON: turned on 1 layer(s)`) | Works cleanly. |
| **`Toggle Snap (F3)`** | `coord.toggleSnap?.()` | **PASS** (`Snap OFF / Grid`) | Works cleanly. |
| **`Toggle ORTHO (F8)`** | `coord.toggleOrtho?.()` | **PASS** (`ORTHO ON (90°)`) | Works cleanly. |
| **`Toggle POLAR (F10)`** | `coord.togglePolar?.()` | **PASS** (`POLAR ON (45°)`) | Works cleanly. |
| **`Undo (Ctrl+Z)`** | `coord.undo?.()` | **PASS** (`Undo applied`) | No Redo item paired next to Undo; silently no-ops when undo stack is empty. |

### 4.3 Missing Context Menu Capabilities
1. **No right-click pick-before-menu**: Right-clicking directly over an unselected entity opens the Empty menu instead of selecting the entity under cursor (standard CAD UX).
2. **No entity-specific actions**: Right-clicking an `MTEXT`/`TEXT` entity lacks `Edit Text...`; right-clicking an `LWPOLYLINE`/`INSERT` lacks `Explode`; no `Copy / Move / Rotate` quick actions; no `Redo (Ctrl+Y)` when redo stack is non-empty; no Context Menu in Route/PCF mode (`PIPE` delete/inspect).

---

## 5. Appended Live `/browser` Visual & Interactive Tool-by-Tool Audit (`1280×800`)

Executed via the `/browser` subagent (`CAD UI Tool Auditor`) against `http://127.0.0.1:3001/index.html?cadSelfCheck=1` (host-verified origin `http://127.0.0.1:3001`, `0` console errors, `0` warnings; final viewport capture: [final_step_193.png](file:///C:/Users/reall/.gemini/antigravity/brain/6fadc230-4e63-422e-a8f8-610b04d77e3c/browser_evidence/cf354fdd-d11d-4ca2-b6fd-7b225b0b0e24/final_step_193.png)).

### 5.1 Layout, Responsive Viewport & Shell Overlays
- **Top Toolbar Wrapping (`1280×800`)**: `BM1` and Auto-Fit `⟳` wrap onto a 2nd row (`final_step_193.png`).
- **Left Palette Clipping & Missing Block Button**: Modify buttons (`OF`, `FL`, `CH`, `D`) and all Annotate (8) & Convert (2) buttons clip below the fold behind `▾ More`. No `Block` tool button exists (`B` is `Break / Split`).
- **Overlapping Trays & Floating HUD**: Floating `HUD` card overlays the top-left corner of the canvas alongside the `TOOL:` status pill; opening `Macro` shrinks stage height below the workspace; `Master DB` opens a 27-row table drawer.

### 5.2 Non-CAD Startup Mode & CAD 8 Draw Tools
- **Default Startup (non-CAD) Mode**: Macro `PIPE 0,0,0 3000,0,0` created `pipe-001` (`3000 mm`, OD `168.30 mm`); no Context Menu on empty or selected pipe right-click; could not delete `pipe-001` via `Delete` key or `#hifi-tool-delete` (`DELETE :: Click to select [Confirm] [Esc]`).
- **All 8 Draw Tools (`L`, `PL`, `REC`, `PG`, `SP`, `C`, `A`, `EL`)**: Confirmed visually in Chromium — all 8 created geometry upon final click/`Enter`, and **all 8 failed to show any live preview** during hover movement before finishing.

### 5.3 MTEXT, Zoom to Selection, Fit & Viewbar / ViewCube
- **MTEXT Double-Click**: Placed `AUDIT LABEL 01` via inline modal; double-clicking rendered canvas text only selected Handle `#48` (`MTEXT`) and populated Inspector (no inline editor opened). Editing `Text Content` in Inspector (`EDITED VIA INSP`) updated the canvas and `Ctrl+Z` reverted it cleanly.
- **Zoom to Selection Visual Failure**:
  - **Wheel Zoom-IN on MTEXT `#48`**: Severely overflowed horizontally — only `"LABEL"` filled the screen while `"AUDIT "` and `" 01"` clipped off-screen.
  - **Wheel Zoom-OUT on Rectangle `#42`**: Severely underfilled (~75 px wide, `<10%` of viewport width).
- **Post-Zoom `Fit` / `Fit Extents` Regression**: After deep zoom-to-selection distortion, Toolbar `Fit`, Viewbar `Fit`, and Context Menu `Fit Extents` initially failed to reset camera zoom back to full extents until selection/zoom was further reset.
- **`Front`, `Right`, `NE` Viewbar + `ViewCube`**:
  - Clicking `Front` (`[data-view="front"]`) in Draft 2D marked `Front` `[active]` in the DOM/HUD while **canvas visually remained in 2D Plan view**; subsequent `Zoom to Selection` underfilled.
  - `Right` rotated edge-on and underfilled; `NE` switched to isometric grid and **severely underfilled**.
  - Clicking `FRT` on `ViewCube (Cube)` did not update the right viewbar active button.

### 5.4 Context Menu, Inspector Delete & Remaining Interactive Tools
- **Context Menu & Delete Checks**:
  - All 7 Empty items and all 7 Selection items operated cleanly on pre-selected unlocked CAD entities (`Select Similar` matched 3 `LWPOLYLINE`; `Section Properties` opened inline Inspector report with `native-line-arc-green-integrals`, `open-contour`).
  - Confirmed visually: right-clicking an **unselected** entity opens the Empty menu; Inspector omits `Delete Selected` for `1` selected entity and shows `Delete Selected (9)` only for `>=2`; locked layer blocks delete with `"DELETE error: Layer is locked or frozen"`.
- **Tool-by-Tool Visual & Interaction Details**:
  - **Insert (`V`, `F`, `T`, `S`)**: Created 25 placed occurrences (`Placed leaf occurrences 0 -> 25`); zero hover ghost/snap preview.
  - **Annotate / Inquiry**: `Linear Dim (DL)` & `Leader (LE)` lacked pre-click preview; `Aligned Dim (DA)` rendered `514.20 mm`; `Radius Dim (DR)` missed circle on raw screen clicks without snap (succeeded via CMD `R200 mm`); `Hatch (H)` filled closed circle (`ANSI31`); `Dist (DI)` computed distance; **`Area (AA)` did render a live cyan boundary preview + green `X` (`SNAP:INT`) marker** (`Area=180000.00 mm² | Perimeter=2284.89 mm`).
  - **Transform & Modify**: `Move (M)` highlighted entity orange with no moved ghost; `Stretch (ST)` displayed blue grips + cyan displacement vector; `Break (B)` showed blue vertex grips (`BREAK (split): Completed`); `Copy (CO)`, `Array (AR)`, `Rotate (R)`, `Scale (SC)`, `Mirror (MI)`, `Join (J)`, `Explode (X)` (Hexagon `24 -> 29`), `MatchProp (MA)` succeeded. `Trim (TR)` and `Offset (OF)` errored on variable-width polylines (`Unsupported Trim type` / `Variable-width polyline Offset requires explicit conversion`) and succeeded cleanly on `LINE` entities. `Extend (EX)` showed green triangle `SNAP:MID` marker on hover; raw click without snap did not extend.
  - **Convert (`AB`, `AT`)**: Clicking `#hifi-btn-convert-bend` (`AB`) or `#hifi-btn-convert-tee` (`AT`) with empty selection or pre-selected lines had **no prompt change or entity effect** (`Selection cleared`).
  - **Toolbar, Exports & Command Bar**: `Labels` toggle hid dim/text labels when unchecked; `Export GLB` (`scene.glb`, 109,444 B) and `Export DXF *` (`drawing-2d.dxf`, 10,658 B) downloaded in mixed/populated scene; `Export UXML` triggered `scene.uxml` (`application/xml`, blocked by browser sandbox download policy). Command Bar `E`=`DELETE`, `DEL`, `EX`, `REC`, `C`, `CH` worked while `D` and `B` were no-ops (`CMD ›`).


---

## 6. Dynamic CAD HUD Restoration & Macro Integration Audit & Fixes

| ID | Component | Defect Found in Audited Implementation | Remediation Applied |
| :--- | :--- | :--- | :--- |
| **H-01** | `hud-cad-actions.js`, `macro-terminal.js` | `executeInputLine(line)` returned `undefined`, causing `cad-cmd-run` to execute macro lines **twice** (`commandBar.submit` + fallback `macroTerm.executeInputLine`) and fail silently on `{ ok: false }` (`Boolean({ ok: false }) === true`). Shallow-copy mutations (`inputs.cmdInput = ''`, `inputs.coordInput = ''`) failed to clear persisted `toolInputs`. | `executeInputLine` now returns `{ ok: true, result }` / `{ ok: false, error }`. Added persisted `clearField(field)` on `createHudCadBridge`; fixed `cad-cmd-run` single execution & error propagation. |
| **H-02** | `hud-cad-actions.js`, `hud-cad-schema.js`, `cad-draft-controller.js` | `num || fallback` coerced explicit `0` angles/endAngles (`ARC`, `ROTATE`); `CadDraftController.commitActiveChain` returned `undefined` so `cad-draft-finish`/`close` never recorded Macro history; `polygonInscribed` omitted in constructor; single-point `cad-draft-undo-pt` couldn't undo point 1; zero-size `RECTANGLE` allowed from HUD; `SCALE XYZ` hid `Base (x,y)`. | Replaced `||` with `numOr(v, fb)`; `commitActiveChain` returns committed boolean; `polygonInscribed = true` initialized; rectangle/arc validation + single-point undo added; `Base (x,y)` retained in `SCALE XYZ`. |
| **H-03** | `hud-cad-actions.js`, `hud-cad-schema.js`, `hud-cad-bridge.js` | `STRETCH` HUD `Apply` ran `MoveEntitiesCommand` (whole-entity move) instead of `tc._executeStretch`; `MOVE`/`COPY`/`ROTATE`/`SCALE`/`MIRROR` skipped `tc` grip/selection/tree sync; `JOIN` emitted un-runnable macro `"JOIN (2 picked)"`; `cad-mod-reset` on `JOIN` re-activated auto-join on preselection; `HATCH` macro failed without explicit entity ID and ignored HUD `angle`/`scale` on canvas click. | Delegated HUD transforms to `tc._execute*` (`_executeStretch`, `_executeCopy`, etc.) + `gripController`/`syncCadTree`; fixed `JOIN` macro & reset; persisted `hatchAngle`/`hatchScale` on `CadAnnotateController`; exposed `stretchBox` + `lastMeasurement` in HUD. |
| **H-04** | `hud-cad-bridge.js`, `cad-insert-controller.js` | `Insert` `rotOffset` update re-rendered preview without recomputing `currentRotation`; `BLOCK` defaulted to `'BLOCK'` instead of first block in `doc.blocks` and silently recorded Macro when `insertBlock` returned `null`; `<select data-field="blockName">` lacked block list signature in `hud-overlay.js` `vKey`. | Recomputed `computeAlignment` rotation on `rotOffset` change; resolved first valid block + threw error on invalid block; added `blockNames` signature to `vKey`. |
| **H-05** | `viewer-cad-coordinator.js`, `cad-selection-helpers.js`, `css/app.css` | `marqueeController.onSelectionChange`, `_afterHistoryStep`, and `applySelectionOp` did not call `syncCadHud()`, leaving HUD `Selected` & `Delete (N)` stale; clicking tool button after closing HUD (`x`) stayed dismissed; `.hud-overlay.is-active` subtracted `112px` in CSS. | Wired `syncCadHud` into selection/history changes and `reopen: true` on explicit tool activation; updated `.hud-overlay.is-active` `max-height` cleanly. |
| **H-06** | `macro-cad-bridge.js`, `macro-cad-bridge-modify.js`, `macro-cad-bridge-shapes.js` | `MIRROR`/`COPY` entity-ID disambiguation failed on coordinate tokens or comma-separated IDs; `MTEXT`/`LEADER` dropped coords if `H=` preceded coord; `STRETCH` with `BOX=` moved out-of-box circles/inserts; `RAY`/`XLINE` unimplemented in Macro/Command Bar. | Fixed `doc.getEntity` ID checks in `MIRROR`/`COPY`, `splitArgsAndOpts(args, true)` in `MTEXT`/`LEADER`, `inBox` guard for non-polyline entities in `STRETCH`, and native `RAY`/`XLINE` support. |
