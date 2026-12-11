// Application-local runtime policy. Engineering dimensions are never inferred here.
export const RUNTIME_SETTINGS=Object.freeze({
 maxWorkers:{label:'Maximum concurrent engineering jobs',initial:4,min:1,max:32},
 reservedWorkers:{label:'Interactive lanes reserved',initial:1,min:0,max:31},
 maxBackground:{label:'Concurrent background jobs',initial:1,min:1,max:32},
 interactiveWindowMs:{label:'Interactive preference (ms)',initial:250,min:0,max:10000},
 backgroundMaxDelayMs:{label:'Maximum idle-preferred task deferral (ms)',initial:1000,min:0,max:60000},
 agingMs:{label:'Queue priority aging (ms)',initial:2000,min:1,max:60000},
 authorityRetryDelayMs:{label:'Authority retry interval after transport failure (ms)',initial:15000,min:0,max:600000},
 authorityTimeoutMs:{label:'Authority response timeout (ms)',initial:15000,min:100,max:600000},
 preparationTimeoutMs:{label:'Preparation response timeout (ms)',initial:5000,min:100,max:600000},
 projectTimeoutMs:{label:'Project storage timeout (ms)',initial:10000,min:100,max:600000},
 supportLabelSpacingPx:{label:'Support label screen spacing (px, 0 show all)',initial:24,min:0,max:256},
 fittingSpatialPicking:{label:'Indexed physical fitting picking (1 enabled, 0 full scan)',initial:1,min:0,max:1},
 fittingOverviewThresholdPx:{label:'3D fitting/support overview below pixels (0 disabled)',initial:2,min:0,max:16},
 pipeOverviewThresholdPx:{label:'3D pipe overview diameter below pixels (0 disabled)',initial:1,min:0,max:8},
 pipeFarThresholdPx:{label:'3D pipe medium-detail diameter below pixels',initial:3,min:1,max:32},
 pipeOverviewMode:{label:'Subpixel pipe display (1 centerline, 0 surface)',initial:1,min:0,max:1},
 pipeOverviewRadialSegments:{label:'3D subpixel pipe overview radial segments',initial:4,min:3,max:8},
 pipeOverviewCompact:{label:'Merge exact contiguous collinear centerlines in 3D overview (1 enabled, 0 individual spans)',initial:1,min:0,max:1},
 pipeOverviewCapacity:{label:'Centerline overview records per spatial batch',initial:8192,min:16,max:65536},
 pipeOverviewCellMm:{label:'Centerline overview spatial cell width (mm)',initial:200000,min:1000,max:2000000},
 pipeInstanceCapacity:{label:'Pipe instances per 3D batch',initial:512,min:16,max:8192},
 pipeLineCapacity:{label:'Pipe records per 2D batch',initial:256,min:16,max:8192},
 pipeSpatialCellMm:{label:'Pipe spatial cell width (mm)',initial:20000,min:1000,max:1000000},
 exportDxfOccurrenceBlocks:{label:'DXF standalone pipe/valve/annotation occurrence blocks (1 enabled, 0 ordinary entities)',initial:0,min:0,max:1},
 exportDxfConnectedNetworkBlock:{label:'DXF rigid translation / Z rotation of eligible connected network (1 enabled, 0 ordinary entities)',initial:0,min:0,max:1},
 exportDxfFittingMeshes:{label:'DXF export authored fitting and support meshes (1 physical, 0 centerlines)',initial:0,min:0,max:1},
 exportDxfPipeMeshes:{label:'DXF export authored pipe wall meshes (1 physical, 0 centerlines)',initial:0,min:0,max:1},
 exportDxfPipeRadialSegments:{label:'DXF physical pipe circumferential segments',initial:24,min:6,max:128},
 exportPhysicalInsulation:{label:'Include authored physical insulation in GLB (1 enabled, 0 hidden)',initial:1,min:0,max:1},
 analyzePhysicalInsulation:{label:'Include authored physical insulation in solid contact analysis (1 enabled, 0 hidden)',initial:1,min:0,max:1},
 showPipeInsulation:{label:'Show authored pipe and fitting insulation in 3D (1 enabled, 0 hidden)',initial:0,min:0,max:1},
 pipeInsulationRadialSegments:{label:'Physical pipe insulation circumferential segments',initial:24,min:6,max:128},
 insulationOpacityPercent:{label:'Insulation display opacity (%)',initial:35,min:1,max:100},
 liveGeometryWorkers:{label:'Live fitting geometry workers (1 enabled, 0 local)',initial:1,min:0,max:1},
 maxGeometryWorkers:{label:'Maximum geometry computation workers',initial:2,min:1,max:16},
 geometryWorkerIdleMs:{label:'Idle geometry worker retention (ms)',initial:30000,min:0,max:600000},
 propertyEditorPageSize:{label:'Property definition editor rows per page',initial:50,min:5,max:1000},
 inventoryReportPageSize:{label:'Inventory / support report rows per page',initial:100,min:10,max:1000},
 inventoryCsvChunkRows:{label:'Occurrence CSV rows per encoding chunk',initial:512,min:16,max:16384},
 inventoryBatchRecords:{label:'Inventory records per initial transfer',initial:20000,min:100,max:1000000},
 inventoryTimeoutMs:{label:'Inventory response timeout (ms)',initial:30000,min:100,max:600000},
 geometryTimeoutMs:{label:'Geometry response timeout (ms)',initial:30000,min:100,max:600000},
 solidBooleanToleranceMicrometres:{label:'Solid Boolean welding tolerance (µm)',initial:1,min:1,max:1000},
 solidBooleanMaxWork:{label:'Solid Boolean work budget',initial:2000000,min:1000,max:100000000},
 solidContactWorkerMeshMiB:{label:'Retained contact worker mesh buffer budget (MiB, 0 releases after each analysis)',initial:256,min:0,max:8192},
 solidContactCachedTriangles:{label:'Contact triangle acceleration cache count (0 disables)',initial:250000,min:0,max:2000000},
 solidContactCaptureCacheMiB:{label:'Retained contact capture cache (MiB, 0 disables)',initial:64,min:0,max:4096},
 solidContactClearanceMm:{label:'Physical surface clearance search distance (mm, 0 contact only)',initial:0,min:0,max:100000},
 solidContactCellMm:{label:'Physical contact 3D spatial cell width (mm)',initial:20000,min:100,max:1000000},
 solidContactIncludePipePairs:{label:'Include pipe-to-pipe physical wall contacts (1 enabled, 0 analytic screen only)',initial:1,min:0,max:1},
 solidContactToleranceTenthsMicrometre:{label:'Physical contact tolerance (0.1 µm units)',initial:1,min:1,max:10000},
 solidContactMaxPairs:{label:'Physical contact candidate-pair budget',initial:100000,min:100,max:1000000},
 solidContactMaxRows:{label:'Physical contact report row budget',initial:2000,min:100,max:100000},
 solidContactPipeRadialSegments:{label:'Physical contact pipe circumferential segments',initial:16,min:6,max:128},
 solidContactTimeoutMs:{label:'Solid contact / Boolean response timeout (ms)',initial:60000,min:1000,max:600000},
 fittingDetailInstancing:{label:'Detailed 3D fitting instancing (1 enabled, 0 individual)',initial:1,min:0,max:1},
 fittingInstanceCapacity:{label:'Detailed fittings per spatial instance batch',initial:256,min:16,max:8192},
 fittingInstanceCellMm:{label:'Detailed fitting instance spatial cell (mm)',initial:200000,min:1000,max:2000000},
 fittingShapeCacheMiB:{label:'Reusable fitting geometry cache budget (MiB, 0 disabled)',initial:64,min:0,max:4096},
 fittingShapeCacheEntries:{label:'Reusable detailed fitting shapes (0 disabled)',initial:256,min:0,max:4096},
 geometryBatchSize:{label:'Components per geometry job',initial:64,min:1,max:1024},
 fittingPublicationBudgetMs:{label:'Fitting publication UI slice (ms)',initial:12,min:1,max:100},
 maxIoWorkers:{label:'Maximum independent file I/O workers',initial:2,min:1,max:16},
 ioWorkerIdleMs:{label:'Idle file worker retention (ms)',initial:30000,min:0,max:600000},
 ioTimeoutMs:{label:'Import/export response timeout (ms)',initial:10000,min:100,max:600000},
 spatialSyncDelayMs:{label:'Spatial background synchronization delay (ms)',initial:0,min:0,max:1000},
 spatialTimeoutMs:{label:'Spatial worker response timeout (ms)',initial:15000,min:100,max:600000},
 compactPortableProjects:{label:'Compact portable project file (1 v2 shared assets/history, 0 legacy v1)',initial:1,min:0,max:1},
 recoveryMeshChunkValues:{label:'Recovery mesh numeric values per worker message',initial:32768,min:128,max:262144},
 recoveryBatchRecords:{label:'Recovery route records per worker message',initial:8192,min:100,max:65536},
 recoveryDelayMs:{label:'Recovery write debounce (ms)',initial:50,min:0,max:60000},
 coldScopedModelRecords:{label:'Route-local cold preparation above model records (0 disabled)',initial:250000,min:0,max:2000000},
 coldScopedRouteRecords:{label:'Maximum local route records for cold preparation',initial:20000,min:1,max:1000000},
 warmIdleDelayMs:{label:'Authority prewarm idle delay (ms)',initial:300,min:0,max:60000},
 warmRouteRecords:{label:'Background prewarm active-route record budget',initial:10000,min:1,max:1000000},
 warmModelRecords:{label:'Background prewarm model record budget',initial:250000,min:1,max:2000000},
 hydrationPublicationBudgetMs:{label:'Authority hydration publication work slice (ms)',initial:12,min:1,max:100},
 hydrationWindow:{label:'Maximum unacknowledged hydration messages',initial:4,min:1,max:16},
 hydrationMessageKiB:{label:'Authority transport estimated message budget (KiB)',initial:1024,min:16,max:65536},
 hydrationInFlightMiB:{label:'Authority transport estimated unacknowledged budget (MiB)',initial:8,min:1,max:512},
 hydrationChunkSize:{label:'Hydration records per message',initial:8192,min:1,max:65536},
 hydrationThreshold:{label:'Stream hydration above records',initial:4096,min:1,max:1000000},
 bendRadialSegments:{label:'Elbow circumferential segments',initial:12,min:6,max:128},
 bendLongitudinalSegments:{label:'Elbow longitudinal segments',initial:24,min:4,max:256},
 reducerRadialSegments:{label:'Reducer circumferential segments',initial:24,min:6,max:128},
 equipmentJointRadialSegments:{label:'Equipment radial joint circumferential segments',initial:48,min:8,max:128},
 teeRadialSegments:{label:'Tee circumferential segments',initial:48,min:8,max:128},
 valveRadialSegments:{label:'Valve circumferential segments',initial:24,min:6,max:128},
 flangeRadialSegments:{label:'Flange circumferential segments',initial:24,min:6,max:128}
});
export function normalizeRuntimeSettings(input={}){
 const out={};
 for(const [key,d] of Object.entries(RUNTIME_SETTINGS)){
  const raw=input?.[key],n=raw===''||raw==null?NaN:Number(raw);
  out[key]=Number.isInteger(n)&&n>=d.min&&n<=d.max?n:d.initial;
 }
 return out;
}
export function createRuntimeSettings({storage,key='engineering.runtime.settings.v1',onWarning=()=>{}}={}){
 let saved;try{saved=JSON.parse(storage?.getItem(key)||'{}');}catch(e){onWarning('Runtime settings could not be read: '+e.message);}
 let current=Object.freeze(normalizeRuntimeSettings(saved)),listeners=new Set();
 return {get:()=>current,update(patch){
  const next=Object.freeze(normalizeRuntimeSettings({...current,...patch}));
  current=next;try{storage?.setItem(key,JSON.stringify(next));}catch(e){onWarning('Runtime settings retained in memory: '+e.message);}
  for(const fn of listeners)fn(next);return next;
 },subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
}
