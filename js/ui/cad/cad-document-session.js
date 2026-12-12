/**
 * js/ui/cad/cad-document-session.js
 *
 * Manages the lifecycle of an active native CAD document in the UI shell:
 * - Lossless DXF parsing into DxfDocument
 * - RenderModel projection via DxfRenderAdapter
 * - Spatial indexing and hit detection
 * - Command execution and undo/redo stacks
 * - Lossless byte-backed DXF export via DxfDocumentWriter
 */

import {DocumentAuthority} from '../../../runtime/cad/document-authority.js';
import {snapshotSubmission} from '../../../runtime/cad/session-command-identity.js';
import { SelectionManager } from '../../../core/selection/selection-manager.js';
import { hasDocumentLayerOrImplicit, wrapWithImplicitLayerClosure } from './cad-layer-closure.js';
import { appLogger } from '../../debug/logger.js';

const MINIMAL_BLANK_DXF = [
  '0', 'SECTION',
  '2', 'HEADER',
  '9', '$ACADVER', '1', 'AC1015',
  '9', '$HANDSEED', '5', '40',
  '9', '$INSUNITS', '70', '4',
  '9', '$MEASUREMENT', '70', '1',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'TABLES',
  '0', 'TABLE', '2', 'LTYPE', '5', '10', '70', '1',
  '0', 'LTYPE', '5', '11', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'LAYER', '5', '12', '70', '1',
  '0', 'LAYER', '5', '13', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'STYLE', '5', '14', '70', '1',
  '0', 'STYLE', '5', '15', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'txt', '4', '',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'DIMSTYLE', '5', '16', '70', '1',
  '0', 'DIMSTYLE', '5', '17', '2', 'STANDARD', '70', '0', '40', '1.0', '41', '2.5', '42', '0.625', '43', '3.75', '44', '1.25', '140', '2.5',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'BLOCK_RECORD', '5', '18', '70', '2',
  '0', 'BLOCK_RECORD', '5', '19', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Model_Space',
  '0', 'BLOCK_RECORD', '5', '1A', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Paper_Space',
  '0', 'ENDTAB',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'BLOCKS',
  '0', 'BLOCK', '5', '1B', '8', '0', '2', '*Model_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Model_Space', '1', '',
  '0', 'ENDBLK', '5', '1C', '8', '0',
  '0', 'BLOCK', '5', '1D', '8', '0', '2', '*Paper_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Paper_Space', '1', '',
  '0', 'ENDBLK', '5', '1E', '8', '0',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'ENTITIES',
  '0', 'ENDSEC',
  '0', 'EOF',
  '',
].join('\n');

export class CadDocumentSession {
  constructor() {
    this.authority=new DocumentAuthority();
    this.document = null;
    this.renderModel = null;
    this.spatialIndex = null;
    this.commandHistory = null;
    this.selectionManager = null;
    this.sourceName = null;
    this.activeLayer = '0';
    this.dirty = false;
    this._savedContentStateId = null;
    this._lastBlockCount = 0;
    this._lastLayerCount = 0;
    this._listeners = new Set();
    this._generation=0;this._editTail=Promise.resolve();
  }

  isDirty() {
    return Boolean(this.document && this.dirty);
  }

  _syncDirtyFlag() {
    this.dirty = Boolean(this.document && this.document.contentStateId !== this._savedContentStateId);
    return this.dirty;
  }

  _reconcileAfterMutation(changeSet) {
    const {renderModel,spatialIndex}=this.authority.getLocalView();
    this.renderModel=renderModel;this.spatialIndex=spatialIndex;
    for(const id of this.selectionManager?.getIds?.()||[]){
      if(!this.document.entityIndex.get(id)||this.document.entityIndex.get(id).state?.deleted)this.selectionManager.remove(id);
    }
    this._lastBlockCount=this.document?.blockRecords?.length||0;
    this._lastLayerCount=this.document?.layerRecords?.length||0;
    this._syncDirtyFlag();
  }
  /** Cooperative migration for UI actions. One authority and one history.
   * Existing synchronous tool controllers remain compatible until migrated.
   */
  _enqueueLocal(run){
    const generation=this._generation,doc=this.document;
    if(!doc)return Promise.reject(Error('No active CAD document'));
    const pending=this._editTail.then(()=>{
      if(generation!==this._generation||doc!==this.document)throw Error('CAD submission superseded by document change');
      return run();
    });
    this._editTail=pending.catch(()=>{});
    return pending;
  }
  submitCommand(command){const captured=snapshotSubmission(command);return this._enqueueLocal(()=>this.executeCommand(captured));}
  submitUndo(){return this._enqueueLocal(()=>this.undo());}
  submitRedo(){return this._enqueueLocal(()=>this.redo());}
  submitSave(fileName,options={}){const captured=snapshotSubmission(options);return this._enqueueLocal(()=>this.saveDxf(fileName,captured));}
  whenIdle(){return this._editTail;}

  setActiveLayer(layerName) {
    const clean = String(layerName || '0').trim() || '0';
    if (this.document && !hasDocumentLayerOrImplicit(this.document, clean)) return false;
    this.activeLayer = clean;
    this._notify('active-layer', { activeLayer: clean });
    return true;
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _notify(reason, detail = {}) {
    this._listeners.forEach((fn) => {
      try { fn({ reason, document: this.document, renderModel: this.renderModel, ...detail }); } catch (_) {}
    });
  }

  hasDocument() {
    return Boolean(this.document);
  }

  createBlankDocument(fileName = 'drawing-2d.dxf') {
    return this.loadDxf(MINIMAL_BLANK_DXF, fileName);
  }

  loadDxf(input, fileName = 'untitled.dxf') {
    appLogger.info('CAD_SESSION_LOAD_START', { fileName });
    this.sourceName = fileName;
    this.authority.open({source:input,options:{fileName}});
    this._generation++;this._editTail=Promise.resolve();
    this.document=this.authority.document;
    const view=this.authority.getLocalView();this.renderModel=view.renderModel;this.spatialIndex=view.spatialIndex;
    this.commandHistory=this.authority.commandHistory;
    this.selectionManager = new SelectionManager();
    this.activeLayer = '0';
    this._savedContentStateId = this.document.contentStateId;
    this.dirty = false;
    this._lastBlockCount = this.document.blockRecords?.length || 0;
    this._lastLayerCount = this.document.layerRecords?.length || 0;

    appLogger.info('CAD_SESSION_LOAD_SUCCESS', {
      fileName,
      entityCount: this.document.entities.length,
      primitiveCount: this.renderModel.primitives.length,
      revision: this.document.revision,
    });
    this._notify('load', { fileName, dirty: false });

    return {
      document: this.document,
      renderModel: this.renderModel,
      stats: this.renderModel.stats,
    };
  }

  saveDxf(fileName = null, options = {}) {
    if (!this.document) throw new Error('No active CAD document to save');
    const name = fileName || this.sourceName || 'document.dxf';
    const sourceDocument=this.document, checkpoint=sourceDocument.contentStateId;
    const save=this.authority.save(options),bytes=save.bytes;
    let delivery='bytes-returned', error=null;
    if(typeof window!=='undefined' && typeof document!=='undefined' && typeof document.createElement==='function'){
      let url=null;
      try {
        url=URL.createObjectURL(new Blob([bytes],{type:'application/dxf'}));
        const a=document.createElement('a');
        a.href=url;
        a.download=name.endsWith('.dxf')?name:`${name}.dxf`;
        a.click();
        delivery='download-initiated';
      }catch(err){
        delivery='download-failed';
        error=err?.message||String(err);
        appLogger.error('CAD_SESSION_DOWNLOAD_FAIL',{message:error});
      }finally{
        if(url!==null){
          // Leave URL alive until the browser has queued the download.
          try{setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(_){}
        }
      }
    }
    if(!options.format && !options.version && this.document===sourceDocument && delivery!=='download-failed')this._savedContentStateId=checkpoint;
    this._syncDirtyFlag();
    this._notify('save',{fileName:name,dirty:this.dirty,delivery,error});
    return {bytes,fileName:name,delivery,error,dirty:this.dirty,format:options.format||sourceDocument.source?.format||'ascii',...(save.versionReport?{versionReport:save.versionReport}:{})};
  }

  executeCommand(command) {
    if (!this.document) throw new Error('No active CAD document');
    const wrapped = wrapWithImplicitLayerClosure(this.document, command, this.activeLayer);
    const changeSet = this.authority.executeLocalCommand(wrapped);
    this._reconcileAfterMutation(changeSet);
    this._notify('execute', { changeSet, dirty: this.dirty });
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  undo() {
    if (!this.document || !this.commandHistory?.canUndo) return null;
    const changeSet = this.authority.undo(this.document.revision).changeSet;
    if (changeSet) {
      this._reconcileAfterMutation(changeSet);
      this._notify('undo', { changeSet, dirty: this.dirty });
    }
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  redo() {
    if (!this.document || !this.commandHistory?.canRedo) return null;
    const changeSet = this.authority.redo(this.document.revision).changeSet;
    if (changeSet) {
      this._reconcileAfterMutation(changeSet);
      this._notify('redo', { changeSet, dirty: this.dirty });
    }
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  getEntity(entityId) {
    if (!this.document || !entityId) return null;
    const cleanId = String(entityId),exact=this.document.entityIndex?.get(cleanId);
    if(exact)return exact;
    const handle = cleanId.replace(/^.*:handle:/, '').replace(/^dxf:entity:/, '');
    return this.document.entities.find((e) =>
      e.id === cleanId ||
      e.handle === handle ||
      e.handle === cleanId ||
      e.id?.endsWith(`:handle:${handle}`)
    ) || null;
  }

  getRenderPrimitive(primitiveIdOrEntityId) {
    if (!this.renderModel || !primitiveIdOrEntityId) return null;
    const id = String(primitiveIdOrEntityId);
    const handle = id.replace(/^.*:handle:/, '').replace(/^dxf:entity:/, '');
    return this.renderModel.primitives.find((p) =>
      p.id === id ||
      p.sourceEntityId === id ||
      p.sourceEntityId?.endsWith(`:handle:${handle}`) ||
      p.sourceEntityId?.endsWith(`:${handle}`)
    ) || null;
  }

  clear() {
    this._generation++;this._editTail=Promise.resolve();
    this.authority.close();
    this.document = null;
    this.renderModel = null;
    this.spatialIndex = null;
    this.commandHistory = null;
    this.selectionManager = null;
    this.sourceName = null;
    this.activeLayer = '0';
    this.dirty = false;
    this._savedContentStateId = null;
    this._lastBlockCount = 0;
    this._lastLayerCount = 0;
    this._notify('clear', { dirty: false });
  }
}

export function createCadDocumentSession() {
  return new CadDocumentSession();
}
