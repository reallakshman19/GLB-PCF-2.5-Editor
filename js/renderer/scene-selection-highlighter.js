/**
 * js/renderer/scene-selection-highlighter.js
 *
 * Manages single and multi-entity viewport selection highlights for Three.js
 * meshes, line segments, points, and nested entity groups (e.g. DIMENSION, INSERT).
 */

import {writableFittingMaterial} from './fitting-shape-ownership.js';

export class SceneSelectionHighlighter {
  constructor(highlightHex = 0xf59e0b, emissiveHex = 0x223344) {
    this._highlightHex = highlightHex;
    this._emissiveHex = emissiveHex;
    this._entries = [];
    this._highlightedIds = new Set();
    this._singleMesh = null;
  }

  getSingleHighlighted() {
    return this._singleMesh;
  }

  entityIds() {return this._highlightedIds.values();}

  hasEntityId(id) {
    return Boolean(id && this._highlightedIds.has(id));
  }

  clear() {
    for (const entry of this._entries) {
      if (!entry.node) continue;
      if (entry.mode === 'emissive' && entry.material?.emissive && entry.originalColor) {
        entry.material.emissive.copy(entry.originalColor);
      } else if (entry.mode === 'material-swap' && entry.originalMaterial) {
        entry.node.material?.dispose?.();
        entry.node.material = entry.originalMaterial;
      }
    }
    this._entries = [];
    this._highlightedIds.clear();
    this._singleMesh = null;
  }

  _highlightLeaf(node, visited) {
    if (!node || !node.material || visited.has(node)) return;
    visited.add(node);
    writableFittingMaterial(node);
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    const emissive = materials.find((m) => m?.emissive && typeof m.emissive.clone === 'function');
    if (emissive) {
      this._entries.push({
        node,
        mode: 'emissive',
        material: emissive,
        originalColor: emissive.emissive.clone(),
      });
      emissive.emissive.setHex(this._emissiveHex);
      return;
    }
    const colorMat = materials.find((m) => m?.color && typeof m.color.clone === 'function');
    if (colorMat) {
      const originalMaterial = node.material;
      const cloned = colorMat.clone();
      cloned.color.setHex(this._highlightHex);
      node.material = cloned;
      this._entries.push({
        node,
        mode: 'material-swap',
        originalMaterial,
      });
    }
  }

  highlight(mesh) {
    if (!mesh) {
      this.clear();
      return;
    }
    if (this._singleMesh === mesh && this._entries.length > 0 && this._highlightedIds.size <= 1) {
      return;
    }
    this.clear();
    this._singleMesh = mesh;
    const id = mesh.userData?.sourceEntityId || mesh.userData?.compId || mesh.userData?.id;
    if (id) this._highlightedIds.add(id);
    const visited = new Set();
    if (typeof mesh.traverse === 'function') {
      mesh.traverse((child) => this._highlightLeaf(child, visited));
    } else {
      this._highlightLeaf(mesh, visited);
    }
  }

  highlightEntityIds(rootGroup, entityIds = []) {
    const wanted = new Set((Array.isArray(entityIds) ? entityIds : []).filter(Boolean));
    this.clear();
    if (!rootGroup || wanted.size === 0) return 0;

    const visited = new Set();
    const visit = (node) => {
      const ud = node?.userData;
      const id = ud?.sourceEntityId || ud?.compId || ud?.id;
      if (id && wanted.has(id)) {
        this._highlightedIds.add(id);
        if (typeof node.traverse === 'function') {
          node.traverse((child) => this._highlightLeaf(child, visited));
        } else {
          this._highlightLeaf(node, visited);
        }
      }
    };

    if (typeof rootGroup.traverse === 'function') {
      rootGroup.traverse(visit);
    } else if (Array.isArray(rootGroup.children)) {
      rootGroup.children.forEach(visit);
    }
    return this._highlightedIds.size;
  }
}
