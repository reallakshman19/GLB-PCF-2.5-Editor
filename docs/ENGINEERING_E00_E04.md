# Engineering runtime migration E00–E04, increment 1

Base: da3d65508b654a30d6d787ca9f219bb78349c164.

Production route changes retain references to untouched routes. The viewer maintains a
persistent independent spatial worker with route-level change coalescing and a
revision-aware query API. Its index is derived, not a second mutation authority.
The normalized record store and authority worker/client provide transaction deltas,
reverse dependencies and version-checked undo/redo for the next command migration.
They do not yet own the existing HUD or macro commands.

The spatial index handles plan projection, true XYZ distances and riser intervals.
A plan query without elevation reports vertical ambiguity, not a fabricated pick.
This increment does not implement a full adaptive pool, durable journal, CAD worker
migration, port/attachment schema, or live asynchronous route mutations. Route-level
rather than segment-level synchronization remains a scalability limitation for very
long individual routes. Overflow candidates are scanned for long segment bounds.
Existing legacy synchronous commands remain the sole live mutation path until a
command family is migrated. No operation is blocked by diagnostic availability.

Run: node --test tests/engineering-runtime.smoke.mjs

Increment 2: route projections and metrics reuse unchanged route records. HUD
BREAK uses the indexed worker query with an 80 ms wait budget and exact selected
segment fallback; changed route or cancelled tool results cannot mutate the model.
The focused runtime test suite exercises real worker threads, stale replies,
vertical and overlapping elevation queries, undo/redo and 10k indexed routes.
The separate test workflow does not change existing required checks or app behavior.

R02: scoped preparation executes the same production route handlers in a lazy
persistent worker. LINE/rise/drop, polyline and BREAK HUD operations submit scoped
commands and commit only after checking the original route reference and tool
generation. Fallback is safe because preparation has no mutation authority.
Legacy synchronous macros and commands still commit to the same route store.
This is preparation/commit separation, NOT worker-owned model authority. Other
commands, full-model render traversal and durable recovery remain to migrate.

R02 spatial transport now emits only changed segment envelopes and removals,
compared to the last submitted route geometry. The derived worker applies
segment-local index changes. Detection still scans changed routes and the
route identity collection; it is not yet a fully indexed mutation stream.

R03 increment: route-local attached engineering entities. Valve/flange/tee/reducer
insertion on selected pipe with an explicit station creates shared pipe/fitting
port nodes and trims the run. Missing dimensions retain an unresolved component
without cutting. Supports use segment fraction, typed restraint presets, tags and
ISONOTE; split remaps the attachment. Pipe properties inherit from route spec
with local overrides, custom primitive fields supported by a command API.
Still pending: full network constraints, branch connectivity across routes,
reducer downstream size propagation, blind terminal fitting, full restraint
visualization, durable history/recovery and property inspector integration.

R03 property inspector: selected route segment or attached component can edit
standard fields or add custom text/number/boolean attributes, at route or local
scope, using the same prepared transaction API. Attachment projection shares a
single route lookup rather than recreating maps for each attached component.

R04 increment 1: shared CPU admission scheduler integrated into the two live
worker clients; limits concurrent jobs by core/memory hints, prioritizes
interactive tasks and reserves a foreground lane where possible. This is not a
complete generalized physical worker pool. Route undo/redo uses bounded
collection-record deltas, and toolbar dispatches by CAD vs piping authority.
Render reconciliation fingerprints changed route groups only; the compatibility
scene list and route identity traversal remain. Durable history not yet added.

R04 increment 2: explicit tee branch extension shares its existing port node
within the route; no disconnected duplicate branch point. Reducer sets size on
immediate downstream segment (not a network-wide sizing solver). Explicit
straight-pipe healing requires compatible adjacent segments and unused branch;
ordinary delete still leaves a gap. Selected support restraint gap/stiffness/load
are editable through the same prepared command path. Multi-route connectivity,
constraint propagation, durable recovery and full symbol rendering remain pending.

R04 increment 3: subsequent straight route segments retain preceding segment
property overrides (including tee branch and reducer outlet size). Solid support
symbols compose rest, guide, axial stop and spring using the existing renderer.
Limit-stop direction can be explicitly chosen as axial/lateral; unset direction
is not guessed. Draft 2D support glyph remains the existing simplified cross.

R05 increment 1: explicit Piping 2.5D mode prevents empty plan workspace from
automatically becoming a native DXF document. Engineering project files preserve
authored route records (not external imported reference documents). Explicit
save/open and recovery copy UI use an independent worker. IndexedDB atomic
changed-record checkpoints plus bounded revision journal metadata recover the
latest acknowledged authored model; no persisted undo stack. Failed storage
is advisory; explicit file export can fall back locally. Actual browser IDB
roundtrip not yet verified; transport and project codec tests are added.

R05 increment 2: plan insertion consults the persistent spatial worker for
overlapping pipe elevation candidates, with bounded wait and picked-segment
fallback. A dropdown selects the actual route and segment; station/elevation
inputs resolve along its XYZ axis, including descending risers. New line
anchors support explicit start elevation. Route preparation retains one
previous result in the worker and avoids resending its geometry when the
identical returned route was committed locally. It remains preparation, not
worker-owned live mutation authority.

R05 increment 3: worker conversion snapshots combine the original imported CEG
with authored routes and attachments instead of exporting only the stale
import graph. UXML carries engineering attributes and serialized attachment/
restraint metadata; DXF uses real XYZ centerlines/point labels for fittings.
External format conversion is explicitly lossy relative to editable project
save. Native CAD same-format Save is unchanged. Full external round-trip
reconstruction, PCF writer and GLB engineering extras remain pending.

R05 increment 4: selected pipe endpoints can be explicitly linked to nearby
endpoints on another route via spatial worker lookup. The shared preparation
worker computes connected route translations atomically; read-set validation
prevents overwriting intervening edits. Existing gaps are retained and reported.
Connections survive native project save/recovery and undo. Automatic propagation
for arbitrary individual-node edits, normalized port graph ownership and
multi-route fitting insertion are still pending.

R05 increment 5: explicit connected-network bulk properties preserve local
overrides by default, optionally clear those overrides. Demand-driven
independent inventory worker caches per-route contribution buckets and
recalculates only changed route groups, includes support restraint presets,
pipe centerline length and unresolved counts. UI shows snapshot and CSV,
paginates rows. Quantities are authored geometry only; no catalog mass,
procurement allowance, or complete imported reference MTO claimed.

R05 reconciliation: inventory dialog is modeless; editing remains available during calculation. Recovery status distinguishes pending writes from acknowledged saves, and the connection inspector displays current endpoint gap or unresolved link.

R06 increment 1: CAD window selection reuses indexed geometry extents when all occurrence paths are eligible; mixed-visibility queries cache individual path extents but re-evaluate visibility every time. Existing timing threshold unchanged. Split pipes retain local property overrides.

R06 increment 2: connected node/segment moves and stretch propagate a single displacement through explicit cross-route links and rigid fitting ports; preserve existing gaps and avoid whole-route translation. Incompatible multi-node displacements retain explicit geometry with a warning. Existing synchronous macro callers use the same propagation; HUD node edits use the preparation worker. General rotate/constraint solving remains pending.

R06 increment 3: canonical item owns the shared CAD per-path cache. Native project and local atomic recovery checkpoints preserve bounded route undo/redo delta history. Unsupported history envelopes warn and retain the model. History checkpoint currently transfers the bounded history stack, not an incremental journal of independent records; large-model recovery overhead and actual browser IDB tests remain pending.

R06 increment 4: live macro terminal input and script buttons use ordered asynchronous execution with cooperative per-line yielding and immediate result application. LINE, POLYLINE, MOVE, STRETCH, ROTATE and BREAK reuse production parsing/result formatting and worker-backed transactions. Legacy synchronous entry points and other macro families remain compatible; full migration is not complete.

R07 increment 1: history is persisted as individual immutable records in the existing atomic project-record transaction. Undo/redo updates stack manifests only; branching/pruning removes unused records. Legacy inline-history checkpoints still load; incomplete history warns while preserving current model. Native file export continues to embed history. Browser IndexedDB execution remains to be verified.

R07 increment 2: versioned project-local specification registry with worker-prepared save, assignment, detach and updates to assigned routes. Explicit route overrides and pipeline identity survive registry changes; clearing a route override restores the template value. Component-level overrides remain independent. Effective specs are materialized for legacy projection/catalog consumers; catalog dimensional compliance remains advisory.

R07 increment 3: PCF component conversion writes actual run/branch/support coordinates and engineering attributes, with warnings for unsupported components or missing bore. Existing PCF parser roundtrip tests exercise valve ports. CEG projection retains inline fitting endpoint pairs. GLB export embeds authored editable project in asset extras while preserving mesh chunks; opening an embedded project offers editable restoration. Imported reference meshes are not part of restored authored project. Third-party PCF compatibility and live browser GLB roundtrip still require verification.

R07 reconciliation: viewer GLB restore helper extracted to retain module size contract. MasterDB indexes component families by immutable row-array identity, includes schedule in matching and prefers compatible dimensions. HUD retains unresolved/manual insertion when a dimensional match conflicts; tee branch length no longer guesses run length. Missing schedule on catalog records remains advisory.

R07 increment 4: persistent bounded multi-route preparation working sets (32 routes/100k records default), immutable-object reuse tokens and record-local result transport. Changed node/segment/attachment records preserve unchanged UI object identity; cache eviction re-sends exact source without restarting worker. Existing production handlers still clone affected routes and the live compatibility store remains the single commit authority. Not yet a fully normalized worker-owned mutation engine.

R07 increment 5: connected-network rigid rotation about selected XYZ endpoint/axis runs through worker preparation, preserves links and recalculates orientation. New PIPE_ATTACHMENT and PIPE_SUPPORT macro commands use canonical attached records and explicit stations; BREAK_PIPE also uses prepared execution in async terminal. Legacy SUPPORT_ATTACH and other macro families retain compatibility behavior. General non-rigid constraints and full authority migration remain pending.

R08 increment 1: copy-on-write node move/stretch, append, selected property/restraint changes and topology insertion/split preserve untouched record identities. Prepared command batches defer repeated metrics computation until publication. Compatibility route arrays still copy/scan, and broader transforms/healing still clone routes. This is not full worker-owned model authority.

R08 increment 2: independent modeless diagnostic worker, reusing incremental route transport and shared scheduler. Explicit topology checks, open ends, unresolved attachments and 3D pipe-envelope screening with actual outside diameter/insulation (no nominal bore substitution). Bounded sweep-and-prune marks partial scans, report rows capped with counts. Excludes detailed fitting solids and imported/legacy geometry; advisory only.

R08 increment 3: shared immutable route projection between editor and render reconciler; pipe and automatic corner projection reuse unchanged record/dependency identities, skip redundant fingerprints. Added advisory Node benchmark at 1k/10k/50k segments, contrasting explicit full-clone cost and full projection with copy-on-write and warmed local projections. Not a historical Main comparison or GPU/browser benchmark.

R09 increment 1: shared fixed-topology dependency index and weak predecessor hints drive local record mutation, worker result transport, projection, render reconciliation and spatial update. Full topology/specification changes still use safe full-route reconciliation. Compatibility arrays are still materialized; no second live mutation authority created.

R09 increment 2: incremental route length/orientation/extrema calculation shares one immutable cache across handler diagnostics and engine metrics. Shrinking a unique extremum falls back to an exact axis scan. Authored scene object replacement/removal uses direct root ownership rather than scanning all scene trees and mesh UUIDs. Native imported/CAD fallback retained.

R09 increment 3: authored straight pipes in solid 3D use spatially grouped bounded GPU instance pages, local origins, individual stable IDs, slot-local matrix/color updates, selection/heatmap colors, distance-dependent radial LOD and detached individual-ID GLB export. Legacy/fitting/native CAD/2D paths remain unchanged. Three.js CPU-side regression tests exercise batches; actual GPU browser profiling remains pending.

R09 renderer verification reconciliation: repository root npm ci fails on existing widest-line@^4.1.0 resolution; the new CPU-side Three.js tests install only the exact browser importmap version in an isolated temporary prefix. No application dependency or existing check weakened. Available GPU page lookup now indexes spatial cells directly, avoiding a scan through all partially filled pages.

R09 follow-up: pure heatmap calculation extracted from UI capability initialization (which requires document). Existing UI and instanced renderer share the same calculation. Real Three.js large-batch and raycast regression added.

R09 increment 4: sparse instance pages start with 32 slots and grow up to 512; moving a pipe across spatial cells migrates its slot with selection preserved. Native CAD point/window query loops now reuse a single visibility policy and avoid intermediate allocation/sorting without changing thresholds. Added advisory Windows D-drive Chromium WebGL renderer and IndexedDB reload regression; distinguish actual job result from workflow status.

R09 reconciliation: preserve injected spatial-index searchPoint port while native SpatialIndex2D uses allocation-reduced candidate traversal. Windows browser test uses production import map and actual piping geometry/symbol builders, without unrelated DXF import UI. First browser run reached D:\\ and launched Chromium but stopped before rendering at missing import-map dependency; not counted as a pass.

R10 increment 1: idle bounded active-route warm-up in persistent preparation worker, stage profiling, scheduled/coalesced recovery writes through shared scheduler, fixed-topology route and reversible history record delta transport to IndexedDB. Legacy full history/project format retained on recovery. Removed redundant derived-ID set allocation in viewer route subscription. Main compatibility store remains the sole live commit authority; warm cache is not a second writer.

R10 increment 2: spatially grouped Draft 2D and stick pipe line batches preserve exact existing double-line edges, end caps, dashed centerline lengths, palettes and individual IDs. Bounded dynamic buffers, partial vertex/color updates, direct raycast index-to-component mapping, migration across cells, individual-ID detached export. Fittings, supports, imported components and CAD remain on original paths; 2D mesh-only heatmap behavior unchanged.

R10 increment 3: actual async auxiliary command path using the same production handlers for route deletion, guide operations, inline insert/delete and legacy auto-fit. Scopes restrict transfer for guides/deletion/single-route operations; AUTO_TEE retains full route read scope. Optimistic publication preserves a single live authority. Legacy macro AUTO_BEND/AUTO_TEE/FLANGE_PAIR/SUPPORT_ATTACH migrated to async terminal execution with original semantics; HUD rotate/delete uses async path and fixes undefined attachment attrs / overly broad break preview state guard. Recovery integration corrected after test detected full-route write.

R10 increment 4: demand-driven rendering for authored pipe scenes when no external overlay or native CAD session requires continuous redraw; immutable HUD preview identity avoids rebuilding unchanged preview meshes. PCF/UXML reference graph and component snapshot are included in project/recovery/embedded GLB as a separate record, transmitted only when changed. External raw GLB reference meshes are still not persisted. Native CAD rendering remains continuous.

R10 increment 5: Windows D-drive Chromium test measures cold and repeated warm edit stages, actual 2D/stick rendering/picking/selection, idle frame counts, real compact IndexedDB update plus reference recovery, and 10k/50k/100k authored multi-route stick-mode browser fixtures. These are advisory synthetic measurements, not a full-app or physical-GPU guarantee.

R10 browser reconciliation: first expanded fixture exposed incorrect nearest-line picking at overlapping tolerance, despite the workflow's advisory overall success. Authored 2D line picking now ranks cursor-ray proximity before depth while native CAD and solid picking retain their existing order; added dedicated regression. Actual browser/scale results must be read from the job step.

R11 increment 1: actual camera-transform/projection revisions replace OrbitControls update flag for idle authored redraw. Durable async command capture and publication are FIFO, not merely worker dispatch; project replacement cancels stale queued commands. Spline guide and legacy macro DELETE now use asynchronous production handlers. Main synchronous compatibility authority remains active; no second writer introduced.

R11 increment 2: raw GLB reference source bytes are captured once into a separate JSON-compatible reference record, persisted independently in IndexedDB and embedded editable GLB. Parsed reference scene has independent lifecycle and namespaced, read-only selection identity; full authored profile/theme rebuilds retain it, native CAD temporarily detaches it. Restore failures warn and retain source/authoring. Self-contained GLB only; referenced external resources may be unavailable. Base64 increases source storage size by roughly 33%; external binary asset format remains a future optimization. Fixed spline macro response key compatibility.

R11 reconciliation: first command in an idle mutation queue captures synchronously, retaining existing stale-edit conflict semantics; later async edits remain FIFO. Real Windows Chromium regression now generates a binary GLB mesh, verifies exact bytes, reference scene survival through profile/theme rebuild, independent removal, and raw GLB source recovery after reload. Earlier camera-only candidate browser passed all scale fixtures, but one legacy sync-conflict regression failed; corrected without weakening assertion. Native CAD timing check remains subject to intermittent CI variation; threshold unchanged.

R11 increment 3: production viewer opts into a single live worker commit owner for migrated async route, network and auxiliary commands and async undo/redo. Worker owns model and history during epoch, executes existing handlers, returns revision receipts containing normalized changed-route records and collection positions. UI store is a publication replica; synchronous legacy calls explicitly terminate/relinquish worker before writing. Worker failure before acknowledgment discards isolated unobserved state and resumes existing preparation fallback. Initial hydration clones project model/history excluding imported reference bytes; full topology/network operations retain compatibility arrays. Full removal of legacy sync API/compatibility arrays is not claimed. Added real worker ownership/handoff and failure regression.

R11 increment 4: live worker adopts already cloned seed instead of cloning it again, validates worker history record identity, and records cold hydration separately in real browser scale benchmark. Full application Debug tab now caches validation, does no hidden-tab validation/DOM rendering, coalesces visible updates and paginates components at 100 rows. Viewer shares one component list per publication. Windows browser suite now exercises the live worker authority (including 100k fixture) and boots the actual application using its production importmap except locally pinned Three.js; full shell edit, UI mode switches and hidden Debug work are measured separately. CDN failures are reported, not disguised by renderer fixture success.

R11 increment 5: independent on-demand detailed fitting/equipment mesh surface-contact worker. Captures actual detached production Solid 3D tessellation, shared authored pipe cylinder geometry and static raw GLB meshes, transfers copied vertex/index buffers, builds object and triangle AABB trees, tests actual triangle contact including coplanar separation, uses bounded cached triangle working sets. Pipe/pipe remains analytic; connected contacts are separately labeled. Analysis budgets and exclusions are reported. Does not calculate penetration volume or enclosed containment, does not certify simplified geometry's physical fidelity, and excludes animated/skinned/instanced raw reference geometry. No editing gates.

R11 contact reconciliation: reference mesh transforms captured before cooperative snapshot yields, worker timeout terminates incomplete analysis, exclusions shown in report. Real Chromium regression transfers actual generated equipment box and crossing/separated authored pipe tessellation to independent mesh worker and asserts narrowphase contact parity. Existing native CAD/engineering thresholds unchanged.

R12-01: large-model authority hydration streams acknowledged route headers and bounded node/segment/attachment chunks, other collection chunks, and compact history records. Seed packets exclude source GLB/PCF reference data and diagnostics. Worker activates only after full hydration; cancellation terminates incomplete state. Small projects retain single-message startup. Non-local historical snapshots can still be large; initial full logical data transfer remains necessary. No performance claims until Chromium measurement. Bounded idle warming expanded to 250k engineering records.

R12-02: toolbar auto-fit, keyboard deletion and canvas spline/rotation/delete migrate to ordered async production transactions. Connected rotation applies a single rigid transformation to the selected nodes and the explicit endpoint/fitting-port closure, without rotating unrelated downstream pipe runs. Unresolvable legacy inline attachments remain advisory. Endpoint deletion removes only newly dangling links in the same history transaction, with undo restoration; existing unresolved imported links remain diagnostic. Legacy external synchronous API remains supported.

R12-03: HUD free inline insert and async auto-fit result handling now await commit receipts. Viewer reuses the authored projection directly when no imported list exists and caches combined component arrays by immutable references; projection cache reuses unchanged legacy projections. Active background authority hydration is joined rather than discarded when an edit arrives. Worker publication receipts apply the authoritative model directly without duplicate topology reconciliation or reintroducing removed fields. Toolbar async failures reported. Legacy synchronous compatibility API remains intentionally supported.

R13-01: idle authority sessions survive synchronous compatibility edits; next worker transaction imports only changed record deltas plus changed history/manifest, retaining the explicit exclusive-writer handoff and original in-flight conflict behavior. Reference source bytes remain excluded. Worker queue, CPU execution, synchronization and transport measurements added, and UI metrics/subscriber publication split. Fixed history reorder detection and deletion of absent model fields on replay. Complete array-free normalization is not claimed.

R13-02: Auto Bend/Auto Tee conversion binds exact run, branch and retained center node identities to legacy inline fittings. Port references participate in cross-route adjacency, rigid displacement and rotation, and undo/redo; deletion retains unresolved fittings with warnings. Mid-segment tee conversion reuses existing split helper to retain properties/support station remapping. No proximity inference for already unbound historical fittings. Existing profile callback contract retained; publication substage timings included in transaction profile.

R13-03: IndexedDB schema upgrades in place to v2 with independent raw binary reference assets. GLB bytes, descriptor, model delta and journal publish atomically. Existing v1 Base64 reference records remain readable; replacement/deletion removes the previous binary asset. JSON project and embedded GLB formats retain portable Base64 representation for compatibility. Missing asset recovery preserves authored project with warning. Browser regression inspects actual binary asset and descriptor stores and compares exact recovered bytes. Live reference memory and export still use portable Base64; this is not an end-to-end binary project container.

R13-04: detailed mesh analysis checks enclosed solids even without surface intersections, using closed single-shell edge incidence/orientation checks and consensus ray parity; open/non-manifold/ambiguous containment is reported as inconclusive. Triangle budget applies to parity queries. No general solid Boolean, penetration depth/volume or certified fitting dimensions claimed. Auto-fit uses explicit catalog center-to-end values for bend and run/branch tee trim instead of interpreting center-to-end as bend radius or ignoring tee branch dimensions. Legacy fallback/clamped geometry remains when dimensions unavailable or insufficient space.

R13-05: production viewer prewarms the empty authority after UI initialization. Small-model worker seed adopts transferred state without redundant clone. Recovery diff/history encoding occurs only after its background scheduler lease and uses latest snapshot; no repeated idle timers. Spatial update building coalesces outside publication callback, while an explicit spatial query flushes the current revision immediately. Full app browser reports queue, transport, worker CPU and UI subscriber timings for each edit. No thresholds relaxed.

R14-01: live source GLB capture and recovery now retain ArrayBuffer bytes, without Base64 encoding on import or IndexedDB load. Portable .eng25d JSON serializes the reference to Base64 explicitly; editable GLB stores original bytes in an optional EREF application chunk (unknown chunks are ignored by compliant GLB readers), with a JSON descriptor and source-byte recovery. Re-embedding replaces old EREF chunk. Legacy JSON/GLB references remain readable; malformed asset chunks produce advisory warning and preserve authored project. Third-party preservation of custom chunks is not guaranteed. Added byte-parity tests.

R14-02: explicit, undoable historical fitting-port recovery command in engineering diagnostics. Recognizes only native Auto Bend/Tee source IDs, corroborating converted-center flags, unique exact trimmed endpoint/branch identities and no competing port claims. Ambiguous or unrecognized geometry remains unchanged. Production auxiliary worker performs recovery; user sees count and warning details. No geometric proximity guesses or automatic edits on project load.

R14-03: live authority now installs per-collection and per-route normalized record tables into its existing state store, using exact route ID lookup for scoped commands and fixed-topology dependency hints to update only changed route records. Compatibility arrays share immutable records with those tables and remain cached for production handlers/history; no additional writer or history stack. This is a partial normalization migration, not an array-free command engine. Hydration batches combine route headers and small record chunks into bounded acknowledged transport messages, avoiding per-header task scheduling. Project restore shares the immutable source asset instead of cloning its entire buffer.

R14-04: detailed worker contact reports bounded intersection volume for closed single-shell convex tessellated solids. Uses verified convex halfspaces and polyhedron clipping, computes volume from interior tetrahedra in local coordinates. Unsupported non-convex/open/complex shells or exhausted volume budget remain unquantified, not zero. Adds analytic box overlap/containment/touch/disjoint/open/large-coordinate regression. No general nonconvex B-rep Boolean, penetration depth or certified real geometry fidelity claimed.

R14-05: convex face reconstruction uses a planar convex hull rather than angular sorting of all coplanar triangle vertices, preventing internal triangulation points from corrupting volume. Plane construction work is charged to the analysis budget. Added interior-face-vertex and rotated-box regressions, plus browser intersection report check. Full application startup and 100k hydration are not yet a demonstrated improvement over R13.

R15-01: CAD window selection RCA: the failing fixture uses immutable render snapshots, yet queries repeatedly refine every overlapping candidate's paths. Added eligible extent R-tree for snapshot visible/all policies; native document retains live path visibility and refinement, mutation invalidates snapshot index. Generic contained-subtree traversal avoids per-item predicates for wholly contained branches. Mixed hidden geometry and unbounded ray parity covered. Original 10ms threshold unchanged. Extra snapshot index memory/build cost to be measured; no claim that CI jitter is eliminated.

R15-02: shared local node/segment/stretch kernel reads normalized ID records directly in the live worker for isolated single-command fixed-topology edits; same kernel used by legacy and fallback paths. Multi-command and connected/topology edits retain shared existing handlers. Fixed-order history and publication avoid full collection hash-map construction; changed record identity retained. CAD snapshot selection reuses existing tree whenever all paths visible; second index only for mixed visibility. Added worker/local parity and history replay tests. Synchronous external APIs still remain, not claimed fully retired.

R15-03: retain mutable render-path visibility contract exposed by R06 regression: changes to visible invalidate optimized snapshot extent trees, and mixed-path bounds are cached at construction for fallback. Earlier CAD fixture returned 520 entities in 0.51ms with original threshold, but internal/live visibility regression failed; no assertion removed. Projection aggregation now preallocates once rather than repeated growing-prefix concatenations, avoiding quadratic copies across many short routes. Final timings pending.

R15-04: shared explicit outside-diameter and physical dimension extraction for authored geometry, pipe envelope diagnostics, individual and batched Solid 3D pipe and Draft 2D width. OD is not inferred from NPS/bore; existing approximate fallback remains where explicit values unavailable. Converted Auto Bend solid uses circular tangent arc when valid equal tangent lengths corroborate endpoints; legacy/imported and invalid arcs retain existing approximation. Branch explicit OD and flange dimensions passed through normalized component geometry. Not a comprehensive catalog solid model or wall-thickness/hollow-shell implementation.

R15-05: nonconvex closed-shell intersection reporting gains bounded adaptive cell estimates when exact convex clipping is unsupported. Cells without intersecting triangle AABBs are classified by closed-shell parity; ambiguous/boundary cells remain in upper estimate. Independent pair/cell/work limits preserve worker responsiveness. Valid non-self-intersecting closed tessellation assumed; no general exact Boolean, penetration depth or certified bound for invalid/self-intersecting input. Analytic L-prism overlap and open-shell negative control added.
