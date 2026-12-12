import * as THREE from 'three';
import {captureCadRenderPublication,canPublishAffectedCad} from './cad-render-publication.js';
import {CadNativeLinePages,partitionCadLines} from './cad-native-line-pages.js';
import {buildCadScene} from './cad-scene-builder.js';
import {reconcileCadScene} from './cad-scene-reconcile.js';
import {applyCadHeatmap} from '../ui/heatmap.js';
// Both canvases can reuse classification for the identical authoritative revision.
// GPU buffers and mutable selection remain independently owned. Never cache
// construction lines, whose clipped points can mutate with drawing extents.
const partitions=new WeakMap();
export function partitionNativePublication(model){
 const rows=model?.primitives,source=model?.sourceDocument,revision=source?.revision,documentId=source?.documentId;
 if(!Array.isArray(rows)||!documentId||!Number.isFinite(revision))return partitionCadLines(rows);
 const previous=partitions.get(rows);
 if(previous?.documentId===documentId&&previous.revision===revision)return previous.value;
 const value=partitionCadLines(rows);if(!rows.some(p=>p.unbounded))partitions.set(rows,{documentId,revision,value});return value;
}
export function publishNativeCadScene(renderModel, options = {}) {
    const capacity=this._engineeringSettings?.get().nativeCadPageCapacity??256;
    const pagePolicyChanged=!!this._cadLinePages&&this._cadLinePages.capacity!==capacity;
    if(pagePolicyChanged)options={...options,incremental:false};
    const hasGlobalDependency=Boolean(this._lastCadModel?.hasUnboundedProjection);
    if(options.incremental&&canPublishAffectedCad(this._lastCadModel,renderModel,options.affectedSourceIds)&&this._isCadMode&&this._cadLinePages&&(!this._activeHeatmapField||this._activeHeatmapField==='none')&&this._cadLinePages.reconcileAffected(renderModel,options.affectedSourceIds)){this._lastCadModel=captureCadRenderPublication(renderModel,{knownBounded:true});this.updateGrid();if(options.deferFrame)this.invalidatePresentation();else this.renderNow();return this._cadLinePages.root;}
    const {lines,other}=(!this._activeHeatmapField||this._activeHeatmapField==='none')?partitionNativePublication(renderModel):{lines:[],other:renderModel?.primitives||[]};
    const batchable=lines.length>0,prior=this._cadUnbatchedPrimitives;
    if(options.incremental&&!hasGlobalDependency&&this._isCadMode&&this._cadLinePages&&batchable&&prior?.length===other.length&&prior.every((p,i)=>p===other[i])){this._cadLinePages.reconcile(lines);this._lastCadModel=captureCadRenderPublication(renderModel);this.updateGrid();this._cadLinePages.select(this._selectedEntityIds||[]);if(options.deferFrame)this.invalidatePresentation();else this.renderNow();return this._cadLinePages.root;}
    if(options.incremental&&!hasGlobalDependency&&!batchable&&this._isCadMode&&!this._cadLinePages&&(!this._activeHeatmapField||this._activeHeatmapField==='none')){const root=reconcileCadScene(this,renderModel,THREE,buildCadScene);if(root)return root;}
    this.clear({keepReference:true});
    this._isCadMode = true;this._syncCadOverlays();
    this._lastCadModel = captureCadRenderPublication(renderModel);
    this._lastComponents = null;
    this._lastDomain = null;
    this._applyControlsForProfile(this._visualProfile);
    this._cadTextAtlas?.beginPass({ theme: this._theme, reset: options.resetTextAtlas === true || (options.autoFit !== false && (this._cadTextAtlas?.pageCount || 0) >= 2) });
    if(batchable){this._cadLinePages=new CadNativeLinePages(lines,this._theme,capacity);this._cadUnbatchedPrimitives=other;this._meshGroup.add(this._cadLinePages.root);}
    const cadGroup = buildCadScene(batchable?{...renderModel,primitives:other}:renderModel, THREE, { ...options, theme: this._theme, labelsVisible: this._labelsVisible, textAtlas: this._cadTextAtlas });
    if(batchable)cadGroup.name='cad-unbatched-root';this._meshGroup.add(cadGroup);
    cadGroup.traverse((node) => {
      if (node.userData && (node.userData.compId || node.userData.sourceEntityId)) {
        const id = node.userData.sourceEntityId || node.userData.compId;
        this._meshIndex.set(node.uuid, node.userData);
        this._compIndex.set(id, node.userData);
      }
    });
    if (options.autoFit !== false) {
      const box = this._sceneBoundsBox();
      if (box) this.fitBox(box, 0.04);
      else this.fitAll();
    }
    this.updateGrid();
    this._labelGroup.visible = this._labelsVisible;
    if (this._activeHeatmapField && this._activeHeatmapField !== 'none') {
      applyCadHeatmap(this._meshGroup, this._activeHeatmapField);
    }
    if (this._selectedEntityIds?.length) {
      this._highlightEngineeringIds(this._highlighter,this._selectedEntityIds);
    }
    if(options.deferFrame)this.invalidatePresentation();else this.renderNow();
    return this._cadLinePages?.root||cadGroup;
  }

// Exact page bounds are already maintained for picking; do not traverse every
// batched mesh on each grid update or fit. Other source objects and symbols
// retain the normal Three world-transform bounds calculation.
export function nativeCadSceneBounds(renderer){
 const pages=renderer._cadLinePages,box=pages?.bounds();if(!box)return null;
 for(const root of renderer._meshGroup.children)if(root!==pages.root)box.expandByObject(root);
 if(renderer._symbolGroup.children.length)box.expandByObject(renderer._symbolGroup);
 return box.isEmpty()?null:box;
}
