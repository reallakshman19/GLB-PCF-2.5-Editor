import {DxfSpatialIndex} from '../../formats/dxf/spatial/dxf-spatial-index.js';
import {IncrementalUpdater} from '../../core/commands/cad/incremental-updater.js';
/**
 * runtime/cad/document-authority.js
 *
 * Single mutable authority owning the native CAD document in session (Issue #92 / A04).
 * Enforces atomic execution, monotonic revisions, transaction replay/conflict guards,
 * buffer lifetime guarantees, and read-only projection extraction.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { DxfDocumentParser } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocument } from '../../formats/dxf/model/dxf-document.js';
import { CommandHistory } from '../../core/commands/cad/command-history.js';
import { DxfRenderAdapter } from '../../formats/dxf/render/dxf-render-adapter.js';
import { commandIdentity } from './session-command-identity.js';
import { SessionErrorCode } from './session-envelope.js';

let nextDocId = 1;

export class DocumentAuthority {
  constructor(options = {}) {
    this.document = null;
    this.documentId = null;
    this.sourceRevision = 0;
    this.commandHistory = new CommandHistory();
    this.committedTransactions = new Map(); // transactionId -> { result, payloadDigest, revision }
    this.originalBytes = null;
    this.status = 'CLOSED';
    this.options = { ...options };
    this._renderCache=null;this._spatialCache=null;this._lastChange=null;
  }

  get isReady() {
    return this.status === 'READY' && this.document !== null;
  }

  /**
   * Open a document from byte input or empty template.
   *
   * @param {Object} params
   * @param {ArrayBuffer|Uint8Array|string} [params.source]
   * @param {string} [params.documentId]
   * @param {Object} [params.options]
   * @returns {Object} initial summary
   */
  open({ source = null, documentId = null, options = {} } = {}) {
    if (this.status === 'DISPOSED') { const error = new Error('Authority disposed'); error.code = SessionErrorCode.SESSION_DISPOSED; throw error; }
    if (source !== null && typeof source !== 'string' && !(source instanceof Uint8Array) && !(source instanceof ArrayBuffer)) throw new TypeError('Unsupported native source input');
    let nextDocument, nextBytes = null;
    const assignedId = documentId || `doc:dxf:${Date.now()}:${nextDocId++}`;

    if (source !== null) {
      const bytes = source instanceof Uint8Array
        ? source
        : typeof source === 'string'
        ? new TextEncoder().encode(source)
        : new Uint8Array(source);

      // Copy input bytes to preserve backing buffer
      const safeCopy = new Uint8Array(bytes.length);
      safeCopy.set(bytes);
      nextBytes = safeCopy;

      nextDocument = DxfDocumentParser.parse(typeof source==='string'?source:safeCopy, { ...options, documentId: assignedId });
    } else {
      nextDocument = new DxfDocument({ id: assignedId });
    }

    this.document = nextDocument;
    this.originalBytes = nextBytes;
    this.documentId = assignedId;
    this.sourceRevision = 0;
    this.commandHistory = new CommandHistory();
    this.committedTransactions.clear();
    this.status = 'READY';
    this._renderCache=null;this._spatialCache=null;this._lastChange=null;

    return this.getSummary();
  }

  /**
   * Execute an atomic mutating command.
   *
   * @param {Object} params
   * @param {import('../../core/commands/cad/cad-command.js').CadCommand} params.command
   * @param {number} params.baseRevision - Current revision client believes it is editing
   * @param {string} [params.transactionId] - Optional idempotency key
   * @param {string} [params.payloadDigest] - Checksum/hash of command parameters
   * @returns {Object} Execution result
   */
  executeCommand({ command, baseRevision, transactionId = null, payloadDigest = null }) {
    this._ensureReady();

    if (transactionId && command?.transactionId && transactionId !== command.transactionId) { const e = new Error('Conflicting transaction identifiers'); e.code = SessionErrorCode.TRANSACTION_CONFLICT; throw e; }
    transactionId ||= command?.transactionId || null;
    const actualPayload = transactionId?commandIdentity(command):null;
    // 1. Idempotency Check: already committed?
    if (transactionId && this.committedTransactions.has(transactionId)) {
      const recorded = this.committedTransactions.get(transactionId);
      if (recorded.actualPayload !== actualPayload || (payloadDigest && recorded.payloadDigest && recorded.payloadDigest !== payloadDigest)) {
        const error = new Error(`Transaction ${transactionId} already committed with conflicting payload`);
        error.code = SessionErrorCode.TRANSACTION_CONFLICT;
        throw error;
      }
      return structuredClone(recorded.result);
    }

    // 2. Base Revision Check: stale command?
    if (baseRevision !== this.sourceRevision) {
      const error = new Error(
        `Stale base revision ${baseRevision}; authority is currently at revision ${this.sourceRevision}`
      );
      error.code = SessionErrorCode.STALE_REVISION;
      error.currentRevision = this.sourceRevision;
      error.summary = this.getSummary();
      throw error;
    }

    // 3. Atomic Execution
    const changeSet = this.executeLocalCommand(command);

    // 4. Revision advanced by the shared local authority method

    const result = {
      documentId: this.documentId,
      sourceRevision: this.sourceRevision,
      changeSet,
      contentStateId: this.document.contentStateId,
      dirty: this.document.dirty,
    };

    // 5. Record idempotent transaction
    if (transactionId) {
      this.committedTransactions.set(transactionId, {
        result: structuredClone(result),
        actualPayload,
        payloadDigest,
        revision: this.sourceRevision,
      });
    }

    return result;
  }

  /** Synchronous compatibility path for current in-process editor controllers. */
  executeLocalCommand(command){
    this._ensureReady();
    const changeSet=this.commandHistory.execute(command,this.document);
    this._afterChange(changeSet);
    return changeSet;
  }
  _afterChange(changeSet){
    const from=this.sourceRevision;this.sourceRevision=this.document.revision;
    if(from===this.sourceRevision)return;
    const ids=changeSet?.affectedIds||[],resources=changeSet?.resources||[];
    this._lastChange={fromRevision:from,toRevision:this.sourceRevision,affectedIds:[...ids],full:!ids.length||resources.length>0};
    const render=this._renderCache,spatial=this._spatialCache;
    try{
      if(this._lastChange.full||render&&render.revision!==from||spatial&&spatial.revision!==from){this._renderCache=null;this._spatialCache=null;return;}
      if(render||spatial){
        IncrementalUpdater.reconcile(changeSet,render?.model||null,spatial?.index||null,this.document);
        if(render){render.revision=this.sourceRevision;render.model.sourceDocument.revision=this.sourceRevision;render.model.sourceDocument.entityCount=this.document.entities.length;}
        if(spatial)spatial.revision=this.sourceRevision;
      }
    }catch{this._renderCache=null;this._spatialCache=null;}
  }
  /**
   * Undo last command.
   * @param {number} baseRevision
   * @returns {Object}
   */
  undo(baseRevision) {
    this._ensureReady();
    if (baseRevision !== this.sourceRevision) {
      const error = new Error(`Stale revision for undo: ${baseRevision} !== ${this.sourceRevision}`);
      error.code = SessionErrorCode.STALE_REVISION;
      throw error;
    }

    const changeSet = this.commandHistory.undo(this.document);
    this._afterChange(changeSet);

    return {
      documentId: this.documentId,
      sourceRevision: this.sourceRevision,
      changeSet,
      contentStateId: this.document.contentStateId,
      dirty: this.document.dirty,
      canUndo: this.commandHistory.canUndo,
      canRedo: this.commandHistory.canRedo,
    };
  }

  /**
   * Redo previously undone command.
   * @param {number} baseRevision
   * @returns {Object}
   */
  redo(baseRevision) {
    this._ensureReady();
    if (baseRevision !== this.sourceRevision) {
      const error = new Error(`Stale revision for redo: ${baseRevision} !== ${this.sourceRevision}`);
      error.code = SessionErrorCode.STALE_REVISION;
      throw error;
    }

    const changeSet = this.commandHistory.redo(this.document);
    this._afterChange(changeSet);

    return {
      documentId: this.documentId,
      sourceRevision: this.sourceRevision,
      changeSet,
      contentStateId: this.document.contentStateId,
      dirty: this.document.dirty,
      canUndo: this.commandHistory.canUndo,
      canRedo: this.commandHistory.canRedo,
    };
  }

  /**
   * Save native document bytes.
   * Invariant: Never detaches or mutates this.originalBytes or backing document state.
   *
   * @param {Object} [options]
   * @returns {{ bytes: Uint8Array, contentStateId: string, revision: number }}
   */
  save(options = {}) {
    this._ensureReady();

    const legacy=options.version==='AC1009'?DxfDocumentWriter.writeAsR12(this.document,options):null;
    const output = legacy?legacy.bytes:options.version?DxfDocumentWriter.writeAsVersion(this.document,options.version,{format:options.format}):options.format?DxfDocumentWriter.writeAsFormat(this.document,options.format):DxfDocumentWriter.writeBytes(this.document, options);

    // Return a defensive copy to guarantee transfer doesn't detach worker state
    const safeOutput = new Uint8Array(output.length);
    safeOutput.set(output);

    return {
      documentId: this.documentId,
      revision: this.sourceRevision,
      contentStateId: this.document.contentStateId,
      bytes: safeOutput,
      ...(legacy?{versionReport:legacy.report}:{}),
    };
  }

  /** The direct UI borrows the authority's derived caches, never rebuilds a parallel copy. */
  getLocalView(){
    this._ensureReady();
    const {renderModel}=this.query('RENDER');
    if(!this._spatialCache||this._spatialCache.revision!==this.sourceRevision){const index=new DxfSpatialIndex();index.loadFromDocument(this.document);this._spatialCache={revision:this.sourceRevision,index};}
    return {renderModel,spatialIndex:this._spatialCache.index,sourceRevision:this.sourceRevision};
  }
  /**
   * Execute read-only projection/query.
   *
   * @param {string} queryType
   * @param {*} [params]
   * @returns {*}
   */
  query(queryType, params = {}) {
    this._ensureReady();

    switch (queryType) {
      case 'SUMMARY':
        return this.getSummary();

      case 'RENDER': {
        if(!this._renderCache||this._renderCache.revision!==this.sourceRevision)this._renderCache={revision:this.sourceRevision,model:DxfRenderAdapter.buildRenderModel(this.document)};
        const renderModel=this._renderCache.model;
        return {
          documentId: this.documentId,
          sourceRevision: this.sourceRevision,
          renderModel,
        };
      }

      case 'RENDER_PAGE': {
        if(params.revision!==undefined&&params.revision!==this.sourceRevision){
          const error=new Error('Render paging revision superseded');error.code=SessionErrorCode.STALE_REVISION;throw error;
        }
        const {renderModel}=this.query('RENDER');
        const offset=Math.max(0,Math.trunc(Number(params.offset)||0));
        const limit=Math.min(8192,Math.max(1,Math.trunc(Number(params.limit)||2048)));
        const total=renderModel.primitives.length, end=Math.min(total,offset+limit);
        return {documentId:this.documentId,sourceRevision:this.sourceRevision,total,offset,nextOffset:end<total?end:null,
          primitives:renderModel.primitives.slice(offset,end),...(offset===0?{bounds:renderModel.bounds,stats:renderModel.stats,diagnostics:renderModel.diagnostics}:{})};
      }
      case 'RENDER_DELTA':{
        const from=Number(params.fromRevision),change=this._lastChange;
        if(from===this.sourceRevision)return {documentId:this.documentId,sourceRevision:this.sourceRevision,full:false,removedIds:[],primitives:[]};
        if(!change||change.fromRevision!==from||change.full)return {...this.query('RENDER'),full:true};
        // Construction lines are clipped to drawing extents. A changed finite entity can
        // alter every displayed construction line, so a local-only delta is insufficient.
        const fullRender=this.query('RENDER');
        if(fullRender.renderModel.primitives.some(p=>p.unbounded))return {...fullRender,full:true};
        const view=Object.create(this.document);view.entities=change.affectedIds.map(id=>this.document.getEntity(id)).filter(e=>e&&!e.state?.deleted);
        const partial=DxfRenderAdapter.buildRenderModel(view);
        return {documentId:this.documentId,sourceRevision:this.sourceRevision,full:false,removedIds:change.affectedIds,primitives:partial.primitives,diagnostics:partial.diagnostics};
      }
      case 'HIT_TEST':{
        if(!this._spatialCache||this._spatialCache.revision!==this.sourceRevision){const index=new DxfSpatialIndex();index.loadFromDocument(this.document);this._spatialCache={revision:this.sourceRevision,index};}
        const index=this._spatialCache.index,mode=params.mode||'point';
        const ids=mode==='window'?index.searchWindow(params.bounds,params.options):mode==='crossing'?index.searchCrossing(params.bounds,params.options):index.searchPoint(params.x,params.y,params.tolerance??5,params.options);
        return {documentId:this.documentId,sourceRevision:this.sourceRevision,ids};
      }
      case 'ENTITIES':{
        const rows=Array.isArray(params.ids)?params.ids.map(id=>this.document.getEntity(id)).filter(Boolean):this.document.entities.slice(Math.max(0,params.offset||0),Math.max(0,params.offset||0)+Math.min(1000,Math.max(1,params.limit||100)));
        const clean=(v)=>{if(Array.isArray(v))return v.map(clean);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!['source','rawTags','stream','subEntities','attribs'].includes(k)).map(([k,x])=>[k,clean(x)]));return v;};
        return {documentId:this.documentId,sourceRevision:this.sourceRevision,total:this.document.entities.length,entities:rows.map(e=>clean({id:e.id,handle:e.handle,type:e.type,layerId:e.layerId,layoutId:e.layoutId,space:e.space,geometry:e.geometry,attributes:e.attributes,style:e.style,state:e.state}))};
      }
      case 'LAYERS': {
        const layerMap = this.document.tables?.layers || new Map();
        const layers = Array.from(layerMap.values()).map((l) => ({
          name: l.name,
          color: l.color,
          visible: !l.off && !l.frozen,
          locked: Boolean(l.locked),
          frozen: Boolean(l.frozen),
        }));
        return { documentId: this.documentId, sourceRevision: this.sourceRevision, layers };
      }

      default:
        throw new Error(`Unsupported queryType: ${queryType}`);
    }
  }

  /**
   * Produce lightweight read-only summary for main thread.
   */
  getSummary() {
    if (!this.document) {
      return {
        documentId: this.documentId,
        sourceRevision: this.sourceRevision,
        status: this.status,
      };
    }

    const layerMap = this.document.tables?.layers || new Map();
    const blockMap = this.document.blocks || new Map();

    return {
      documentId: this.documentId,
      sourceRevision: this.sourceRevision,
      status: this.status,
      entityCount: Array.isArray(this.document.entities) ? this.document.entities.length : 0,
      layerCount: layerMap.size || 0,
      blockCount: blockMap.size || 0,
      dirty: Boolean(this.document.dirty),
      contentStateId: this.document.contentStateId,
      canUndo: Boolean(this.commandHistory?.canUndo),
      canRedo: Boolean(this.commandHistory?.canRedo),
    };
  }

  close() {
    this.document = null;
    this.documentId = null;
    this.sourceRevision = 0;
    this.commandHistory = new CommandHistory();
    this.committedTransactions.clear();
    this.originalBytes = null;
    this.status = 'CLOSED';
    this._renderCache=null;this._spatialCache=null;this._lastChange=null;
  }

  dispose() {
    this.close();
    this.status = 'DISPOSED';
  }

  _ensureReady() {
    if (this.status !== 'READY' || !this.document) {
      const error = new Error(`Document authority is not ready (status=${this.status})`);
      error.code = SessionErrorCode.DOCUMENT_NOT_FOUND;
      throw error;
    }
  }
}
