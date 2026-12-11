/**
 * hud/hud-dom-patch.js
 *
 * Focus-preserving HUD body renderer and DOM patcher using the stylesheet's
 * existing .hud-* tokens. Rebuilds structure only when structuralKey changes;
 * otherwise patches live readouts, tables, macro preview, errors, and
 * non-focused controls in place so active inputs keep focus and caret position.
 */

export function escHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fieldControlHtml(f) {
  const idAttr = `data-field="${escHtml(f.id)}"`;
  if (f.type === 'seg') {
    const btns = (f.opts || []).map((o) => {
      const sel = String(o) === String(f.val);
      return `<button type="button" class="hud-seg-btn${sel ? ' active' : ''}" data-action="seg-${escHtml(f.id)}" data-val="${escHtml(o)}">${escHtml(o)}</button>`;
    }).join('');
    return `<div class="hud-seg-group">${btns}</div>`;
  }
  if (f.type === 'chips') {
    const btns = (f.opts || []).map((o) => (
      `<button type="button" class="hud-chip-btn" data-action="chip-${escHtml(f.id)}" data-val="${escHtml(o)}">${escHtml(o)}</button>`
    )).join('');
    return `<div class="hud-chip-row">${btns}</div>`;
  }
  if (f.type === 'select') {
    const opts = (f.opts || []).map((o) => {
      const val = typeof o === 'object' ? o.value : o;
      const lbl = typeof o === 'object' ? o.label : o;
      return `<option value="${escHtml(val)}"${String(val) === String(f.val) ? ' selected' : ''}>${escHtml(lbl)}</option>`;
    }).join('');
    return `<select class="hud-field-input" ${idAttr}>${opts}</select>`;
  }
  if (f.type === 'textarea') {
    return `<textarea class="hud-field-input hud-textarea" rows="2" ${idAttr}${f.placeholder ? ` placeholder="${escHtml(f.placeholder)}"` : ''}>${escHtml(f.val ?? '')}</textarea>`;
  }
  if (f.type === 'badge') {
    return `<div class="hud-field-badge">${escHtml(f.val ?? '')}</div>`;
  }
  const typeAttr = f.type === 'number' ? 'number' : 'text';
  const minAttr = f.min != null ? ` min="${escHtml(f.min)}"` : '';
  const maxAttr = f.max != null ? ` max="${escHtml(f.max)}"` : '';
  const stepAttr = f.step != null ? ` step="${escHtml(f.step)}"` : '';
  const phAttr = f.placeholder ? ` placeholder="${escHtml(f.placeholder)}"` : '';
  return `<input class="hud-field-input" type="${typeAttr}" ${idAttr} value="${escHtml(f.val ?? '')}"${minAttr}${maxAttr}${stepAttr}${phAttr} />`;
}

export function fieldRowHtml(fields = []) {
  const cols = fields.map((f) => (
    `<div class="hud-field-cell" style="flex:${f.flex || 1}" data-field-wrap="${escHtml(f.id)}">
      <div class="hud-field-label">${escHtml(String(f.label || '').toUpperCase())}</div>
      ${fieldControlHtml(f)}
    </div>`
  )).join('');
  return `<div class="hud-field-row">${cols}</div>`;
}

export function infoStripHtml(pairs = []) {
  if (!pairs.length) return `<div class="hud-info-strip" data-hud-slot="info" hidden></div>`;
  const cells = [];
  for (let i = 0; i < pairs.length; i += 2) {
    cells.push(`<span class="hud-info-key">${escHtml(pairs[i])}</span><span class="hud-info-val" title="${escHtml(pairs[i + 1] ?? '—')}">${escHtml(pairs[i + 1] ?? '—')}</span>`);
  }
  return `<div class="hud-info-strip" data-hud-slot="info">${cells.join('')}</div>`;
}

export function segmentTableHtml(rows = []) {
  if (!rows.length) return `<div class="hud-segment-empty" data-hud-slot="table">No segments yet</div>`;
  return `<div class="hud-segment-table" data-hud-slot="table">
    <div class="hud-segment-head"><span>#</span><span>Len</span><span>Axis</span><span>Input</span></div>
    ${rows.slice(-6).map((row) => `
      <div class="hud-segment-row">
        <span>${escHtml(row.index)}</span>
        <span>${escHtml(row.length)}</span>
        <span>${escHtml(row.axis)}</span>
        <span title="${escHtml(row.token || '')}">${escHtml(row.token || '')}</span>
      </div>
    `).join('')}
  </div>`;
}

export function pointTableHtml(rows = []) {
  if (!rows.length) return `<div class="hud-segment-empty" data-hud-slot="table">No vertices yet</div>`;
  return `<div class="hud-segment-table hud-point-table" data-hud-slot="table">
    <div class="hud-segment-head"><span>#</span><span>X</span><span>Y</span><span>Z</span></div>
    ${rows.slice(-8).map((row) => `
      <div class="hud-segment-row">
        <span>${escHtml(row.index)}</span>
        <span>${escHtml(row.x)}</span>
        <span>${escHtml(row.y)}</span>
        <span>${escHtml(row.z ?? 0)}</span>
      </div>
    `).join('')}
  </div>`;
}

export function actionsBarHtml(actions = [], ac = '#3b82f6') {
  const sig = actions.map((a) => `${a.action}:${a.label}:${a.primary ? 1 : 0}:${a.danger ? 1 : 0}`).join('|');
  const html = actions.map((a) => {
    let bg, bdr, clr;
    if (a.primary) { bg = ac; bdr = ac; clr = '#0d1117'; }
    else if (a.danger) { bg = 'rgba(239,68,68,0.15)'; bdr = 'rgba(239,68,68,0.5)'; clr = '#ef4444'; }
    else { bg = 'var(--bg-3)'; bdr = 'var(--steel)'; clr = 'var(--text-secondary)'; }
    return `<button type="button" class="hud-action-btn${a.primary ? ' is-primary' : ''}" data-action="${escHtml(a.action)}" style="background:${bg};border-color:${bdr};color:${clr}">${escHtml(a.label)}</button>`;
  }).join('');
  return `<div class="hud-actions-bar" data-hud-slot="actions" data-actions-sig="${escHtml(sig)}">${html}</div>`;
}

export function headerBarHtml(icon, title, ac, badge = '') {
  return `<div class="hud-header" data-drag style="border-bottom:1px solid ${ac}30;background:${ac}14;" data-hud-slot="header">
    <span class="hud-header-icon" style="color:${ac}">${escHtml(icon)}</span>
    <span class="hud-header-title" style="color:${ac}">${escHtml(title)}</span>
    <span class="hud-badge"${badge ? '' : ' hidden'}>${escHtml(badge)}</span>
    <span class="hud-drag-handle" title="Drag HUD">::</span>
    <button type="button" data-action="hide" class="hud-hide" title="Close">×</button>
  </div>`;
}

export function macroPreviewHtml(previewText = '') {
  return `<div class="hud-macro-preview" data-hud-slot="macro"${previewText ? '' : ' hidden'}>
    <span class="hud-macro-code" title="${escHtml(previewText)}">${escHtml(previewText)}</span>
    <div class="hud-macro-btns">
      <button type="button" class="hud-mini-btn" data-action="cad-macro-run" title="Execute in Macro Terminal">Run</button>
      <button type="button" class="hud-mini-btn" data-action="cad-macro-append" title="Append to Macro Script">+Script</button>
    </div>
  </div>`;
}

export function renderCadSpecHtml(spec, errors = []) {
  const rowsHtml = (spec.rows || []).map((row) => fieldRowHtml(row)).join('');
  const tableHtml = spec.table?.kind === 'points'
    ? pointTableHtml(spec.table.rows)
    : (spec.table?.kind === 'segments' ? segmentTableHtml(spec.table.rows) : '');
  const errHtml = errors.length
    ? `<div class="hud-errors" data-hud-slot="errors">${errors.map((m) => `<div>${escHtml(m)}</div>`).join('')}</div>`
    : `<div class="hud-errors" data-hud-slot="errors" hidden></div>`;

  return headerBarHtml(spec.icon, spec.title, spec.color, spec.stepBadge)
    + (rowsHtml ? `<div class="hud-fields-section">${rowsHtml}</div>` : '')
    + tableHtml
    + infoStripHtml(spec.info || [])
    + macroPreviewHtml(spec.macroPreview)
    + errHtml
    + actionsBarHtml(spec.actions || [], spec.color);
}

export function patchHudRoot(root, structuralKey, buildFullHtml, liveSpec = null, errors = []) {
  const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
  const activeField = activeEl && root.contains(activeEl) ? activeEl.dataset?.field : null;

  if (root.dataset.hudStructureKey !== structuralKey) {
    root.dataset.hudStructureKey = structuralKey;
    root.innerHTML = buildFullHtml();
    return;
  }

  if(!liveSpec){
    // Legacy route HUD uses HTML builders rather than a CAD liveSpec.
    // Update its sibling controls and slots without detaching the focused input.
    const template=document.createElement('template');template.innerHTML=buildFullHtml();
    const next=template.content;
    // A change event from the previous field may run before the next field
    // receives focus. Compare control structure, not activeElement alone.
    const signature=container=>[...container.querySelectorAll('[data-field-wrap]')].map(w=>{
      const c=w.querySelector('[data-field]');
      return [w.dataset.fieldWrap,c?.tagName,c?.type,c?.tagName==='SELECT'?[...c.options].map(o=>[o.value,o.textContent]):null,
        [...w.querySelectorAll('[data-action]')].map(b=>[b.dataset.action,b.dataset.val])];
    });
    if(JSON.stringify(signature(root))!==JSON.stringify(signature(next))||!root.firstChild){
      const start=activeEl?.selectionStart,end=activeEl?.selectionEnd;
      root.replaceChildren(next);
      const target=[...root.querySelectorAll('[data-field]')].find(c=>c.dataset.field===activeField);
      if(target){target.focus({preventScroll:true});if(typeof start==='number'&&typeof end==='number'&&target.setSelectionRange)try{target.setSelectionRange(start,end);}catch{}}
      return;
    }
    for(const ctrl of root.querySelectorAll('[data-field]')){
      if(ctrl===activeEl)continue;
      const fresh=[...next.querySelectorAll('[data-field]')].find(n=>n.dataset.field===ctrl.dataset.field);
      if(fresh&&ctrl.value!==fresh.value)ctrl.value=fresh.value;
    }
    for(const btn of root.querySelectorAll('.hud-seg-btn')){
      const fresh=[...next.querySelectorAll('.hud-seg-btn')].find(n=>n.dataset.action===btn.dataset.action&&n.dataset.val===btn.dataset.val);
      if(fresh)btn.classList.toggle('active',fresh.classList.contains('active'));
    }
    // Replace each non-field top-level slot independently; preserve every
    // field-bearing container (and its actual input elements).
    const oldParts=[...root.children],freshParts=[...next.children];
    if(oldParts.length===freshParts.length)for(let i=0;i<oldParts.length;i++){
      const old=oldParts[i],fresh=freshParts[i];
      if(!old.querySelector('[data-field], [data-field-wrap]')&&!old.matches('[data-field-wrap]')&&old.outerHTML!==fresh.outerHTML)old.replaceWith(fresh.cloneNode(true));
    }else{
      // A conditional information/action region changed shape.
      // Keep the current field containers only when they can be paired.
      const currentFields=oldParts.filter(n=>n.matches('[data-field-wrap]')||n.querySelector('[data-field-wrap]'));
      const freshFields=freshParts.filter(n=>n.matches('[data-field-wrap]')||n.querySelector('[data-field-wrap]'));
      if(currentFields.length===freshFields.length){freshFields.forEach((n,i)=>n.replaceWith(currentFields[i]));root.replaceChildren(next);}
      else root.replaceChildren(next);
      if(activeEl&&root.contains(activeEl))activeEl.focus({preventScroll:true});
    }
    return;
  }
  const badgeEl = root.querySelector('.hud-badge');
  if (badgeEl && liveSpec.stepBadge != null) {
    badgeEl.hidden = !liveSpec.stepBadge;
    badgeEl.textContent = liveSpec.stepBadge;
  }

  const infoEl = root.querySelector('[data-hud-slot="info"]');
  if (infoEl && liveSpec.info) infoEl.outerHTML = infoStripHtml(liveSpec.info);

  const tblEl = root.querySelector('[data-hud-slot="table"]');
  if (tblEl && liveSpec.table) {
    tblEl.outerHTML = liveSpec.table.kind === 'points'
      ? pointTableHtml(liveSpec.table.rows)
      : segmentTableHtml(liveSpec.table.rows);
  }

  const macroWrap = root.querySelector('[data-hud-slot="macro"]');
  const macroCodeEl = root.querySelector('.hud-macro-code');
  if (macroWrap && macroCodeEl && liveSpec.macroPreview != null) {
    macroWrap.hidden = !liveSpec.macroPreview;
    macroCodeEl.textContent = liveSpec.macroPreview;
    macroCodeEl.title = liveSpec.macroPreview;
  }

  const errEl = root.querySelector('[data-hud-slot="errors"]');
  if (errEl) {
    if (errors.length) {
      errEl.hidden = false;
      errEl.innerHTML = errors.map((m) => `<div>${escHtml(m)}</div>`).join('');
    } else {
      errEl.hidden = true;
      errEl.innerHTML = '';
    }
  }

  for (const row of (liveSpec.rows || [])) {
    for (const f of row) {
      if (f.type === 'seg') {
        root.querySelectorAll(`[data-action="seg-${f.id}"]`).forEach((btn) => {
          btn.classList.toggle('active', String(btn.dataset.val) === String(f.val));
        });
      } else if (f.id !== activeField || f.val === '') {
        const ctrl = root.querySelector(`[data-field="${f.id}"]`);
        if (ctrl && String(ctrl.value) !== String(f.val ?? '')) ctrl.value = String(f.val ?? '');
      }
    }
  }

  const actionsEl = root.querySelector('[data-hud-slot="actions"]');
  if (actionsEl && liveSpec.actions) {
    const nextSig = liveSpec.actions.map((a) => `${a.action}:${a.label}:${a.primary ? 1 : 0}:${a.danger ? 1 : 0}`).join('|');
    if (actionsEl.dataset?.actionsSig !== nextSig) {
      actionsEl.outerHTML = actionsBarHtml(liveSpec.actions, liveSpec.color);
    }
  }
}
