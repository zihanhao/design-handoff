/* UI controller: file import, layer tree, props panel, slices export, modal, toasts. */
(function () {
  const { util: U } = window.DH;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = U.esc;

  // ---------- icons ----------
  const ICON = {
    frame: '<path d="M2 4.6h10M2 4.6V3M12 4.6V3M2 9.4h10M2 9.4V11M12 9.4V11"/>',
    group: '<rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1.6" stroke-dasharray="2.2 1.8"/>',
    rect: '<rect x="2.4" y="2.4" width="9.2" height="9.2" rx="1.8"/>',
    ellipse: '<ellipse cx="7" cy="7" rx="4.6" ry="4.6"/>',
    text: '<path d="M3 3.2h8M7 3.2v8M5 11.2h4"/>',
    path: '<path d="M2 10.5l3.2-5.5 2.4 3.2 2-2.2 2.4 4.5"/>',
    image: '<rect x="2" y="2.6" width="10" height="8.8" rx="1.6"/><circle cx="5" cy="5.6" r="1"/><path d="M2.6 10l2.6-2.6 1.8 1.8 2-2 2.4 2.4"/>',
    line: '<path d="M2.4 11.6L11.6 2.4"/>',
    unknown: '<circle cx="7" cy="7" r="3"/>',
  };
  function ico(type) {
    return `<svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${ICON[type] || ICON.unknown}</svg>`;
  }
  const COPY_SVG = '<svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="4.5" width="7" height="7" rx="1.4"/><path d="M9.5 4.5V3.4A1.4 1.4 0 008.1 2H3.4A1.4 1.4 0 002 3.4v4.7a1.4 1.4 0 001.4 1.4h1.1"/></svg>';

  const SCALES = [['0.5', '0.5x'], ['1', '1x'], ['2', '2x'], ['3', '3x'], ['4', '4x']];

  // ---------- state ----------
  const state = {
    view: null, viewport: null, kind: '', name: '',
    tree: [], artIndex: 0, sel: null,
    tab: 'layers', search: '',
    expanded: new Map(), sliceOverride: new Map(), sliceOpts: new Map(),
    globalScale: 1, globalFormat: 'png',
    exporting: false,
  };
  window.__deliver = state;

  // ---------- small helpers ----------
  const fmtNum = (v) => {
    const n = Number(v);
    if (!isFinite(n)) return String(v);
    return Number.isInteger(n) ? String(n) : String(U.round(n, 2));
  };
  function kindLabel(k) { return k === 'sketch' ? 'SKETCH' : k === 'figma' ? 'FIGMA JSON' : k === 'svg' ? 'SVG' : k.toUpperCase(); }
  function toast(msg, kind) {
    const wrap = $('#toast-wrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, 2600);
  }
  async function copyText(text, label) {
    const s = String(text == null ? '' : text);
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(s);
      else throw new Error('fallback');
      toast(`已复制 ${label ? label + '：' : ''}${s.replace(/\s+/g, ' ').slice(0, 44)}`, 'ok');
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        toast('已复制', 'ok');
      } catch (e2) { toast('复制失败，请手动选择', 'warn'); }
    }
  }

  // ---------- tree helpers ----------
  function findPath(node, id, trail) {
    trail = trail || [];
    trail.push(node);
    if (node.id === id) return trail.slice();
    for (const c of node.children || []) {
      const p = findPath(c, id, trail);
      if (p) return p;
    }
    trail.pop();
    return null;
  }
  function subtreeMatch(node, q) {
    if ((node.name || '').toLowerCase().includes(q)) return true;
    for (const c of node.children || []) if (subtreeMatch(c, q)) return true;
    return false;
  }
  function isFlagged(id) {
    if (state.sliceOverride.has(id)) return state.sliceOverride.get(id);
    const n = state.view && state.view.find ? state.view.find(id) : null;
    if (n && n.isArtboard) return true;
    return !!(n && n.slice);
  }
  function sliceOpt(id) {
    return state.sliceOpts.get(id) || { scale: state.globalScale, format: state.globalFormat };
  }
  function getSlices() {
    if (!state.view) return [];
    const out = []; const seen = new Set();
    for (const ab of state.tree) {
      if (isFlagged(ab.id) && !seen.has(ab.id)) { seen.add(ab.id); out.push(ab); }
      U.walk(ab, (n) => {
        if (n !== ab && isFlagged(n.id) && !seen.has(n.id)) { seen.add(n.id); out.push(n); }
      });
    }
    return out;
  }
  function formats() {
    const f = [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WEBP']];
    if (state.kind === 'svg') f.push(['svg', 'SVG']);
    return f;
  }

  // ---------- rendering: artboard bar / tree ----------
  function renderArtboardBar() {
    const bar = $('#artboard-bar');
    bar.innerHTML = '';
    if (!state.tree.length) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    state.tree.forEach((ab, i) => {
      const b = document.createElement('button');
      b.className = 'ab-btn' + (i === state.artIndex ? ' active' : '');
      b.textContent = ab.name || `画板 ${i + 1}`;
      b.title = `${Math.round(ab.w)} × ${Math.round(ab.h)}`;
      b.addEventListener('click', () => switchArtboard(i));
      bar.appendChild(b);
    });
  }

  function switchArtboard(i, keepSel) {
    if (!state.view || i === state.artIndex) return;
    state.artIndex = i;
    state.sel = null;
    state.view.setArtboard(i, true);
    renderArtboardBar();
    renderTree();
    syncSliceSelection();
    if (!keepSel) renderProps();
  }

  function renderTree() {
    const box = $('#tree');
    box.innerHTML = '';
    const ab = state.tree[state.artIndex];
    if (!ab) { box.innerHTML = '<div class="tree-empty">暂无图层，请先导入设计稿</div>'; return; }
    const q = state.search.trim().toLowerCase();

    const build = (node, depth) => {
      if (q && !subtreeMatch(node, q)) return;
      const hasKids = node.children && node.children.length > 0;
      const expandedDefault = depth <= 1;
      const expanded = q ? true : (state.expanded.has(node.id) ? state.expanded.get(node.id) : expandedDefault);
      const el = document.createElement('div');
      el.className = 'tree-item' + (state.sel === node.id ? ' active' : '');
      el.dataset.id = node.id;
      el.style.paddingLeft = (8 + depth * 14) + 'px';
      el.innerHTML = `<span class="caret ${expanded && hasKids ? 'open' : ''}">${hasKids ? '▸' : ''}</span>` +
        `<span class="ico">${ico(node.type)}</span>` +
        `<span class="tname">${esc(node.name || '未命名')}</span>` +
        (isFlagged(node.id) && !node.isArtboard ? '<span class="badge-slice">切</span>' : '');
      el.addEventListener('click', (e) => {
        if (e.target.closest('.caret') && hasKids) {
          state.expanded.set(node.id, !expanded);
          renderTree();
        } else {
          selectNode(node.id);
        }
      });
      el.addEventListener('dblclick', () => {
        if (hasKids) { state.expanded.set(node.id, !expanded); renderTree(); }
      });
      el.addEventListener('mouseenter', () => { if (state.view) state.view.setHover(node.id); });
      el.addEventListener('mouseleave', () => { if (state.view) state.view.setHover(null); });
      box.appendChild(el);
      if (hasKids && expanded) for (const c of node.children) build(c, depth + 1);
    };
    build(ab, 0);
    if (!box.children.length) box.innerHTML = '<div class="tree-empty">没有匹配的图层</div>';
  }

  function syncTreeActive() {
    $$('#tree .tree-item').forEach((el) => el.classList.toggle('active', el.dataset.id === state.sel));
    const act = $('#tree .tree-item.active');
    if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
  }
  function syncTreeHover(id) {
    $$('#tree .tree-item.hover').forEach((el) => el.classList.remove('hover'));
    if (id) { const el = $(`#tree .tree-item[data-id="${id}"]`); if (el) el.classList.add('hover'); }
  }

  function ensureVisible(id) {
    const ab = state.tree[state.artIndex];
    if (!ab) return;
    const path = findPath(ab, id);
    if (!path || path.length < 2) return;
    let changed = false;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      if (!(a.children && a.children.length)) continue;
      const cur = state.expanded.has(a.id) ? state.expanded.get(a.id) : (i <= 1);
      if (!cur) { state.expanded.set(a.id, true); changed = true; }
    }
    if (changed) renderTree();
  }

  function selectNode(id) {
    state.sel = id || null;
    if (state.view) state.view.select(state.sel);
    ensureVisible(state.sel);
    syncTreeActive();
    syncTreeHover(null);
    renderProps();
    syncSliceSelection();
  }
  function clearSelection() {
    if (!state.sel) return;
    state.sel = null;
    if (state.view) state.view.select(null);
    syncTreeActive();
    renderProps();
  }
  function focusNode(id) {
    if (!state.view) return;
    const idx = state.tree.findIndex((ab) => ab.id === id || !!findPath(ab, id));
    if (idx < 0) return;
    if (idx !== state.artIndex) switchArtboard(idx, true);
    selectNode(id);
  }

  function onViewSelect(id) {
    const nid = id || null;
    if (state.sel === nid) return;
    state.sel = nid;
    ensureVisible(nid);
    syncTreeActive();
    renderProps();
    syncSliceSelection();
  }
  function onZoomChange(z) {
    const el = $('#zoom-val');
    if (el) el.textContent = Math.round(z * 100) + '%';
  }

  // ---------- rendering: slices list ----------
  function selectHTML(optName, id, current, options) {
    return `<select class="select" data-opt="${optName}" data-id="${esc(id)}">` +
      options.map(([v, label]) => `<option value="${v}" ${String(v) === String(current) ? 'selected' : ''}>${label}</option>`).join('') +
      '</select>';
  }
  function syncSliceSelection() {
    $$('.slice-item').forEach((el) => el.classList.toggle('is-sel', el.dataset.id === state.sel));
  }
  function renderSlices() {
    const list = $('#slice-list');
    const slices = getSlices();
    $('#slice-count').textContent = String(slices.length);
    if (!slices.length) { list.innerHTML = '<div class="slice-empty">暂无切图。在画布或图层树选中图层后，勾选「设为切图」即可加入此列表。</div>'; return; }
    list.innerHTML = '';
    for (const n of slices) {
      const opt = sliceOpt(n.id);
      const flag = isFlagged(n.id);
      const item = document.createElement('div');
      item.className = 'slice-item' + (state.sel === n.id ? ' is-sel' : '');
      item.dataset.id = n.id;
      item.innerHTML = `
        <div class="slice-main">
          <span class="ico">${ico(n.type)}</span>
          <span class="slice-name" data-focus="${esc(n.id)}" title="${esc(n.name)}">${esc(n.name || '未命名')}</span>
          ${n.isArtboard ? '<span class="slice-tag">画板</span>' : ''}
          <span class="slice-dim">${Math.round(n.w)}×${Math.round(n.h)}</span>
          ${!n.isArtboard && flag ? `<button class="icon-btn sm" data-unflag="${esc(n.id)}" title="取消切图">×</button>` : ''}
        </div>
        <div class="slice-ctrl">
          ${selectHTML('scale', n.id, String(opt.scale), SCALES)}
          ${selectHTML('format', n.id, String(opt.format), formats())}
          <button class="icon-btn sm" data-export="${esc(n.id)}" title="下载此切图">↓</button>
        </div>`;
      list.appendChild(item);
    }
  }

  function syncSliceSelects() {
    $$('select[data-opt]').forEach((sel) => {
      const id = sel.dataset.id;
      const key = sel.dataset.opt;
      const opt = sliceOpt(id);
      const val = key === 'scale' ? String(opt.scale) : String(opt.format);
      if (sel.value !== val) sel.value = val;
      if (sel.value !== val) sel.value = key === 'scale' ? '1' : 'png';
    });
  }

  function setNodeOpt(id, patch) {
    const cur = sliceOpt(id);
    state.sliceOpts.set(id, Object.assign({}, cur, patch));
    syncSliceSelects();
  }
  function toggleFlag(id, flag) {
    state.sliceOverride.set(id, !!flag);
    renderSlices();
    if (state.sel === id) renderProps();
    renderTree();
  }

  // ---------- rendering: props panel ----------
  function highlightCss(css) {
    return esc(css)
      .replace(/^([a-z-]+):/gm, '<span class="p">$1</span>:')
      .replace(/(#[0-9A-Fa-f]{3,8}|rgba?\([^)]*\))/g, '<span class="c">$1</span>');
  }
  function numBox(label, value, copyVal, extraCls) {
    return `<div class="num-box ${extraCls || ''}" data-copy="${esc(copyVal != null ? copyVal : value)}" title="点击复制 ${esc(label)}"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span></div>`;
  }
  function kv(label, val, copy) {
    return `<div class="kv" ${copy != null ? `data-copy="${esc(copy)}" title="点击复制"` : ''}><span class="label">${esc(label)}</span><span class="val">${esc(val)}</span></div>`;
  }
  function fillRow(f) {
    if (f.kind === 'solid') {
      return `<div class="p-row" data-copy="${esc(f.hex)}" title="点击复制色值">
        <span class="swatch" style="background:${U.cssColor(f.hex, f.alpha)}"></span>
        <span class="hex">${esc(f.hex)}</span>
        ${f.alpha < 0.999 ? `<span class="meta">${Math.round(f.alpha * 100)}%</span>` : ''}
        <span class="copy-ico">${COPY_SVG}</span></div>`;
    }
    if (f.kind === 'gradient') {
      return `<div class="p-row" data-copy="${esc(f.css)}" title="点击复制渐变 CSS">
        <span class="swatch" style="background:${esc(f.css)}"></span>
        <span class="meta" style="flex:1">${f.type === 'radial' ? '径向渐变' : '线性渐变'}${f.stops && f.stops.length ? ' · ' + f.stops.map((s) => s.hex).join(' → ') : ''}</span>
        <span class="copy-ico">${COPY_SVG}</span></div>`;
    }
    return `<div class="p-row static"><span class="swatch" style="background:repeating-conic-gradient(#2a3646 0 25%, #1a2433 0 50%) 0 0/8px 8px"></span><span class="meta">图片填充（使用原始位图）</span></div>`;
  }
  function borderRow(bd) {
    const posLabel = U.BORDER_POS_LABELS[bd.position] || bd.position;
    const copy = `${fmtNum(bd.thickness)}px solid ${U.cssColor(bd.hex, bd.alpha)}`;
    return `<div class="p-row" data-copy="${esc(copy)}" title="点击复制 border CSS">
      <span class="swatch" style="background:${U.cssColor(bd.hex, bd.alpha)}"></span>
      <span class="hex">${bd.hex}</span>
      <span class="meta">${fmtNum(bd.thickness)}px · ${posLabel}</span>
      <span class="copy-ico">${COPY_SVG}</span></div>`;
  }
  function shadowRow(sh) {
    const css = `${sh.inner ? 'inset ' : ''}${fmtNum(sh.x)}px ${fmtNum(sh.y)}px ${fmtNum(sh.blur)}px ${fmtNum(sh.spread)}px ${U.cssColor(sh.hex, sh.alpha)}`;
    return `<div class="p-row" data-copy="${esc(css)}" title="点击复制 box-shadow">
      <span class="swatch" style="background:${U.cssColor(sh.hex, sh.alpha)}"></span>
      <span class="meta" style="flex:1">${sh.inner ? '内阴影 · ' : ''}x ${fmtNum(sh.x)} / y ${fmtNum(sh.y)} / blur ${fmtNum(sh.blur)} / spread ${fmtNum(sh.spread)}</span>
      <span class="copy-ico">${COPY_SVG}</span></div>`;
  }

  function buildPropsHTML(info) {
    const b = info.box;
    const radArr = Array.isArray(info.radius) ? info.radius : [info.radius, info.radius, info.radius, info.radius];
    const hasRad = radArr.some((v) => v > 0);
    const html = [];
    html.push(`<div class="props-head">
      <div class="props-title">
        <span class="props-name" title="${esc(info.name)}">${esc(info.name || '未命名')}</span>
        <span class="chip accent">${esc(info.typeLabel)}</span>
      </div>
      <div class="props-sub">${esc(info.id)}${info.isArtboard ? ' · 根画板' : ''}</div>
    </div>`);
    html.push('<div class="props-body scroll">');

    // position & size
    html.push(`<div class="sec">
      <div class="sec-title">位置与尺寸 <span>点击数值复制</span></div>
      <div class="grid4">
        ${numBox('X', fmtNum(b.x), b.x)}${numBox('Y', fmtNum(b.y), b.y)}
        ${numBox('W', fmtNum(b.w), b.w)}${numBox('H', fmtNum(b.h), b.h)}
      </div>
      ${(b.rotation || b.opacity < 0.999) ? `<div class="grid2 mt8">
        ${b.rotation ? numBox('旋转', fmtNum(b.rotation) + '°', b.rotation) : ''}
        ${b.opacity < 0.999 ? numBox('不透明度', Math.round(b.opacity * 100) + '%', b.opacity) : ''}
      </div>` : ''}
    </div>`);

    if (hasRad) {
      const labels = ['圆角 上左', '圆角 上右', '圆角 下右', '圆角 下左'];
      html.push(`<div class="sec"><div class="sec-title">圆角</div><div class="grid4">
        ${radArr.map((v, i) => numBox(labels[i], fmtNum(v), v, 'static')).join('')}
      </div></div>`);
    }
    if (info.fills && info.fills.length) {
      html.push(`<div class="sec"><div class="sec-title">填充${info.fills.length > 1 ? ` · ${info.fills.length} 层` : ''}</div>${info.fills.map(fillRow).join('')}</div>`);
    }
    if (info.borders && info.borders.length) {
      html.push(`<div class="sec"><div class="sec-title">边框${info.borders.length > 1 ? ` · ${info.borders.length} 层` : ''}</div>${info.borders.map(borderRow).join('')}</div>`);
    }
    if (info.shadows && info.shadows.length) {
      html.push(`<div class="sec"><div class="sec-title">阴影</div>${info.shadows.map(shadowRow).join('')}</div>`);
    }
    if (info.text) {
      const t = info.text;
      html.push(`<div class="sec">
        <div class="sec-title">文本</div>
        <div class="text-content" data-copy="${esc(t.content)}" title="点击复制文案">${esc(t.content)}</div>
        <div class="kv-grid">
          ${kv('字体', t.fontFamily || '—')}
          ${kv('字重', t.fontWeight)}
          ${kv('字号', fmtNum(t.fontSize) + 'px')}
          ${kv('行高', t.lineHeight ? fmtNum(t.lineHeight) + 'px' : '自动')}
          ${kv('字距', fmtNum(t.letterSpacing) + 'px')}
          ${kv('对齐', U.ALIGN_LABELS[t.align] || t.align || '—')}
          ${kv('颜色', t.hex, t.hex)}
          ${t.italic ? kv('斜体', '是') : ''}
        </div>
      </div>`);
    }

    // CSS
    html.push(`<div class="sec">
      <div class="sec-title">CSS 代码 <span>点击右上角复制</span></div>
      <div class="code-wrap">
        <pre class="code">${highlightCss(info.css)}</pre>
        <button class="code-copy" data-copy="${esc(info.css)}" title="复制 CSS">${COPY_SVG}</button>
      </div>
    </div>`);

    // slice
    const flagged = isFlagged(info.id);
    const opt = sliceOpt(info.id);
    html.push(`<div class="sec"><div class="sec-title">切图与导出</div>
      <div class="slice-controls">
        <label class="chk" title="${info.isArtboard ? '画板默认包含在切图列表中' : '加入「切图」列表，可批量导出'}">
          <input type="checkbox" id="flag-slice" ${flagged ? 'checked' : ''} ${info.isArtboard ? 'disabled' : ''}><span>设为切图</span>
        </label>
        ${selectHTML('scale', info.id, String(opt.scale), SCALES)}
        ${selectHTML('format', info.id, String(opt.format), formats())}
        <button class="btn btn-primary btn-sm" data-export="${esc(info.id)}">下载切图</button>
      </div>
    </div>`);

    html.push('</div>');
    return html.join('');
  }

  function emptyPropsHTML() {
    return `<div class="props-empty">
      <h3>属性面板</h3>
      <p>导入设计稿后，点选画布上的任意图层，这里会显示它的位置尺寸、圆角、填充、边框、阴影、文本样式与 CSS 代码。</p>
      <ul>
        <li>点击任意数值 / 色值即可复制</li>
        <li>选中图层后，鼠标划过其他图层会显示两者间距</li>
        <li>「切图」页可勾选图层加入切图，并批量打包下载</li>
      </ul>
    </div>`;
  }
  function docSummaryHTML() {
    if (!state.view) return emptyPropsHTML();
    const slices = getSlices();
    return `<div class="props-empty">
      <h3>文档概览</h3>
      <div class="doc-stats">
        <div class="stat"><div class="sv">${state.tree.length}</div><div class="sk">画板 / 顶层图层</div></div>
        <div class="stat"><div class="sv">${slices.length}</div><div class="sk">可导出切图</div></div>
      </div>
      <p style="margin-top:16px">在画布上点选图层，或在左侧图层树选择，即可查看属性、间距与 CSS。</p>
      <ul>
        <li>鼠标划过其他图层：显示两图层间距</li>
        <li>点击数值 / 色值：复制到剪贴板</li>
        <li>按住 <span class="kbd">空格</span> 拖拽平移，<span class="kbd">⌘/Ctrl</span> + 滚轮缩放</li>
        <li>「切图」页可批量设置倍率并打包 ZIP 下载</li>
      </ul>
    </div>`;
  }
  function renderProps() {
    const panel = $('#props-panel');
    if (!state.view) { panel.innerHTML = emptyPropsHTML(); return; }
    if (!state.sel) { panel.innerHTML = docSummaryHTML(); return; }
    const info = state.view.getInfo(state.sel);
    if (!info) { panel.innerHTML = docSummaryHTML(); return; }
    panel.innerHTML = buildPropsHTML(info);
    const body = $('.props-body', panel);
    if (body) body.scrollTop = 0;
  }

  // ---------- export ----------
  function filenameFor(name, scale, ext) {
    return `${U.sanitizeName(name || 'slice')}@${scale}x.${ext}`;
  }
  async function exportOne(id) {
    if (!state.view || state.exporting) return;
    const o = Object.assign({}, sliceOpt(id));
    let info = null;
    try { info = state.view.getInfo(id); } catch (e) { info = null; }
    if (!info) { toast('请选择要导出的图层', 'warn'); return; }
    try {
      const res = await state.view.exportNode(id, { scale: +o.scale, format: o.format });
      const fileName = filenameFor(info.name, o.scale, res.ext);
      U.download(res.blob, fileName);
      toast(`已下载 ${fileName}（${res.width}×${res.height}）`, 'ok');
    } catch (err) {
      console.error(err);
      toast('导出失败：' + (err && err.message ? err.message : err), 'err');
    }
  }

  async function exportAll() {
    if (!state.view || state.exporting) return;
    const slices = getSlices();
    if (!slices.length) { toast('没有可导出的切图', 'warn'); return; }
    state.exporting = true;
    const btn = $('#btn-export-all');
    const oldText = btn.textContent;
    btn.disabled = true;
    try {
      const files = [];
      for (let i = 0; i < slices.length; i++) {
        const n = slices[i];
        btn.textContent = `导出中 ${i + 1}/${slices.length}…`;
        const o = Object.assign({}, sliceOpt(n.id));
        const info = state.view.getInfo(n.id) || { name: n.name };
        const res = await state.view.exportNode(n.id, { scale: +o.scale, format: o.format });
        const fileName = filenameFor(info.name || n.name, o.scale, res.ext);
        const buf = new Uint8Array(await res.blob.arrayBuffer());
        files.push({ name: fileName, data: buf });
        await new Promise((r) => setTimeout(r, 0));
      }
      if (files.length === 1) {
        U.download(new Blob([files[0].data], { type: 'application/octet-stream' }), files[0].name);
        toast(`已导出 ${files[0].name}`, 'ok');
      } else {
        const zipBlob = window.DH.zip.writeZip(files);
        const zipName = U.sanitizeName(state.name.replace(/\.[^.]+$/, '') || 'slices') + '-slices.zip';
        U.download(zipBlob, zipName);
        toast(`已导出 ${files.length} 个切图：${zipName}`, 'ok');
      }
    } catch (err) {
      console.error(err);
      toast('导出失败：' + (err && err.message ? err.message : err), 'err');
    } finally {
      state.exporting = false;
      btn.disabled = false;
      btn.textContent = oldText;
    }
  }

  // ---------- mount / import ----------
  function destroyView() {
    if (state.view) {
      try { state.view.destroy(); } catch (e) { /* noop */ }
      state.view = null;
    }
  }
  function resetDocState() {
    state.tree = []; state.artIndex = 0; state.sel = null;
    state.expanded = new Map(); state.sliceOverride = new Map(); state.sliceOpts = new Map();
    state.search = '';
    const si = $('#tree-search'); if (si) si.value = '';
  }
  function syncGlobalFormatOptions() {
    const sel = $('#global-format');
    const opts = formats().map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    sel.innerHTML = opts;
    if (!formats().some(([v]) => v === state.globalFormat)) state.globalFormat = 'png';
    sel.value = state.globalFormat;
  }
  function afterMount(kind, name) {
    state.kind = kind;
    state.name = name || '';
    state.tree = state.view.tree;
    state.artIndex = 0;
    state.sel = null;
    state.globalFormat = 'png';
    state.globalScale = 1;
    $('#empty-state').classList.add('hidden');
    $('#drop-mask').classList.remove('show');
    $('#doc-meta').innerHTML = `<span class="meta-name" title="${esc(name)}">${esc(name)}</span><span class="chip accent">${kindLabel(kind)}</span>`;
    $('#stage-hint').textContent = '滚轮平移 · ⌘/Ctrl+滚轮 缩放 · 空格拖拽 · 点击查看属性 / 划过测量间距';
    syncGlobalFormatOptions();
    renderArtboardBar();
    renderTree();
    renderSlices();
    if (state.tree[0]) selectNode(state.tree[0].id); else renderProps();
  }

  async function mountCanvas(doc) {
    destroyView(); resetDocState();
    const view = new window.DH.CanvasView(state.viewport, { onSelect: onViewSelect, onHover: syncTreeHover, onZoom: onZoomChange });
    state.view = view;
    await view.load(doc);
    afterMount(doc.kind, doc.name);
  }
  async function mountSvg(svgText, name) {
    destroyView(); resetDocState();
    const view = new window.DH.SvgView(state.viewport, { onSelect: onViewSelect, onHover: syncTreeHover, onZoom: onZoomChange });
    state.view = view;
    view.load(svgText);
    afterMount('svg', name);
  }

  async function loadSketchBuffer(buf, name) {
    const doc = await window.DH.parseSketch(buf, name);
    await mountCanvas(doc);
    toast(`已解析 Sketch：${doc.artboards.length} 个画板`, 'ok');
  }
  async function loadJsonText(text, name) {
    let json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('JSON 解析失败：' + e.message); }
    const doc = window.DH.parseFigmaJson(json);
    if (name) doc.name = name;
    await mountCanvas(doc);
    toast(`已解析 JSON：${doc.artboards.length} 个画板`, 'ok');
  }
  async function loadSvgText(text, name) {
    await mountSvg(text, name);
    toast(`已解析 SVG：${state.tree.length} 个顶层图层`, 'ok');
  }
  async function loadFigBuffer(buf, name) {
    let files = null;
    try { files = await window.DH.zip.readZip(buf); } catch (e) { files = null; }
    if (files && files.has('document.json')) { await loadSketchBuffer(buf, name); return; }
    openFigHelp();
  }
  async function handleFiles(fileList) {
    for (const file of Array.prototype.slice.call(fileList || [])) {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.svg')) await loadSvgText(await file.text(), file.name);
        else if (lower.endsWith('.json')) await loadJsonText(await file.text(), file.name);
        else if (lower.endsWith('.sketch')) await loadSketchBuffer(await file.arrayBuffer(), file.name);
        else if (lower.endsWith('.fig')) await loadFigBuffer(await file.arrayBuffer(), file.name);
        else {
          const head = await file.slice(0, 300).text();
          if (/<svg[\s>]/i.test(head)) await loadSvgText(await file.text(), file.name);
          else toast(`不支持的格式：${file.name}（支持 .sketch / .svg / .json / .fig）`, 'warn');
        }
      } catch (err) {
        console.error(err);
        toast((err && err.message) || '加载失败', 'err');
      }
    }
  }
  async function loadDemo() {
    try {
      const json = window.DH.demoData();
      const doc = window.DH.parseFigmaJson(json);
      doc.name = 'Deliver Demo（示例）';
      await mountCanvas(doc);
      toast('已加载内置示例，点选画布或图层树试试', 'ok');
    } catch (err) {
      console.error(err);
      toast('示例加载失败：' + (err && err.message ? err.message : err), 'err');
    }
  }

  // ---------- modal ----------
  function openModal(html, hook) {
    const bd = $('#modal-backdrop'), m = $('#modal');
    m.innerHTML = html;
    bd.classList.remove('hidden');
    if (hook) hook(m);
  }
  function closeModal() {
    $('#modal-backdrop').classList.add('hidden');
    $('#modal').innerHTML = '';
  }
  function openFigHelp() {
    openModal(`<h3>关于 .fig 源文件</h3>
      <p>Figma 的 <b>.fig</b> 是私有二进制格式（内嵌 kiwi 编码），浏览器端无法直接解析。可以用下面任意一种方式导入：</p>
      <ol>
        <li>在 Figma 里选中画板 → 右键 <b>Copy/Paste as → Copy as SVG</b>，保存为 .svg 后拖进本页面；</li>
        <li>把 figma.com 的文件链接（或 File Key）和 Personal Access Token 填到 <b>Figma API</b> 中直接拉取；</li>
        <li>用 Figma 社区插件（如 "Figma to JSON" / "Design Tokens"）导出 JSON 后上传。</li>
      </ol>
      <div class="modal-actions">
        <button type="button" class="btn" data-act="cancel">关闭</button>
        <button type="button" class="btn btn-primary" data-act="api">用 Figma API 拉取</button>
      </div>`, (m) => {
      $('[data-act="cancel"]', m).onclick = closeModal;
      $('[data-act="api"]', m).onclick = () => openApiModal();
    });
  }
  function openApiModal(prefill) {
    openModal(`<h3>从 Figma REST API 拉取设计稿</h3>
      <p>输入 Figma 文件链接或 File Key，以及个人访问令牌（Personal Access Token，需 file_read 权限）。Token 仅保存在当前页面内存中，请求直接发往 <b>api.figma.com</b>，不经过任何第三方服务器。</p>
      <form id="api-form" autocomplete="off">
        <label class="f">文件链接或 File Key<input class="input" id="fig-key" placeholder="https://www.figma.com/design/AbC123…/xxx 或 AbC123…" value="${esc(prefill || '')}"></label>
        <label class="f">Personal Access Token<input class="input" id="fig-token" type="password" placeholder="figd_…"></label>
        <div class="modal-err" id="api-err"></div>
        <div class="modal-actions">
          <button type="button" class="btn" data-act="cancel">取消</button>
          <button type="submit" class="btn btn-primary">拉取设计稿</button>
        </div>
      </form>
      <p class="note">获取 Token：Figma → 头像菜单 → Settings → Security → Personal access tokens。</p>`, (m) => {
      $('[data-act="cancel"]', m).onclick = closeModal;
      const form = $('#api-form', m);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const raw = $('#fig-key', m).value.trim();
        const token = $('#fig-token', m).value.trim();
        const errBox = $('#api-err', m);
        errBox.textContent = '';
        const km = /(?:file|design|proto|board)\/([A-Za-z0-9]+)/.exec(raw);
        const key = km ? km[1] : raw;
        if (!key) { errBox.textContent = '请填写 Figma 文件链接或 File Key'; return; }
        if (!token) { errBox.textContent = '请填写 Personal Access Token'; return; }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true; btn.textContent = '拉取中…';
        try {
          const json = await window.DH.fetchFigmaFile(key, token);
          const doc = window.DH.parseFigmaJson(json);
          doc.name = (json.name || 'Figma 文件') + '（API）';
          closeModal();
          await mountCanvas(doc);
          toast(`已拉取「${doc.name}」· ${doc.artboards.length} 个画板`, 'ok');
        } catch (err) {
          errBox.textContent = (err && err.message) || '拉取失败';
          btn.disabled = false; btn.textContent = '拉取设计稿';
        }
      };
      setTimeout(() => { const el = $(prefill ? '#fig-token' : '#fig-key', m); if (el) el.focus(); }, 30);
    });
  }

  // ---------- events ----------
  function bindEvents() {
    const fileInput = $('#file-input');
    const pick = () => { fileInput.value = ''; fileInput.click(); };
    $('#btn-open').addEventListener('click', pick);
    $('#empty-open').addEventListener('click', pick);
    fileInput.addEventListener('change', () => { if (fileInput.files && fileInput.files.length) handleFiles(fileInput.files); });
    $('#btn-demo').addEventListener('click', loadDemo);
    $('#empty-demo').addEventListener('click', loadDemo);
    $('#btn-api').addEventListener('click', () => openApiModal());

    $('#zoom-in').addEventListener('click', () => state.view && state.view.zoomBy(1.25));
    $('#zoom-out').addEventListener('click', () => state.view && state.view.zoomBy(0.8));
    $('#zoom-fit').addEventListener('click', () => state.view && state.view.fit());
    $('#zoom-100').addEventListener('click', () => state.view && state.view.setZoom(1));

    // tabs
    $('#left-tabs').addEventListener('click', (e) => {
      const t = e.target.closest('.tab'); if (!t) return;
      state.tab = t.dataset.tab;
      $$('#left-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      $('#pane-layers').classList.toggle('hidden', state.tab !== 'layers');
      $('#pane-slices').classList.toggle('hidden', state.tab !== 'slices');
      if (state.tab === 'slices') renderSlices();
    });

    $('#tree-search').addEventListener('input', (e) => { state.search = e.target.value || ''; renderTree(); });

    $('#global-scale').addEventListener('change', (e) => {
      state.globalScale = +e.target.value;
      for (const n of getSlices()) state.sliceOpts.set(n.id, { scale: state.globalScale, format: state.globalFormat });
      syncSliceSelects();
    });
    $('#global-format').addEventListener('change', (e) => {
      state.globalFormat = e.target.value;
      for (const n of getSlices()) state.sliceOpts.set(n.id, { scale: state.globalScale, format: state.globalFormat });
      syncSliceSelects();
    });
    $('#btn-export-all').addEventListener('click', exportAll);

    // delegated: copy / export / unflag / focus
    document.addEventListener('click', (e) => {
      const cp = e.target.closest('[data-copy]');
      if (cp) { copyText(cp.dataset.copy, cp.classList.contains('code-copy') ? 'CSS' : ''); return; }
      const ex = e.target.closest('[data-export]');
      if (ex) { exportOne(ex.dataset.export); return; }
      const uf = e.target.closest('[data-unflag]');
      if (uf) { toggleFlag(uf.dataset.unflag, false); return; }
      const fo = e.target.closest('[data-focus]');
      if (fo) { focusNode(fo.dataset.focus); return; }
    });
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('select[data-opt]')) {
        const id = t.dataset.id, key = t.dataset.opt;
        setNodeOpt(id, key === 'scale' ? { scale: +t.value } : { format: t.value });
      } else if (t.id === 'flag-slice') {
        toggleFlag(state.sel, t.checked);
      }
    });

    // modal
    $('#modal-backdrop').addEventListener('click', (e) => { if (e.target === $('#modal-backdrop')) closeModal(); });

    // keyboard
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#modal-backdrop').classList.contains('hidden')) { closeModal(); return; }
        clearSelection();
      }
    });

    // drag & drop
    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0;
    window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('#drop-mask').classList.add('show'); });
    window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop-mask').classList.remove('show'); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); dragDepth = 0; $('#drop-mask').classList.remove('show');
      const files = e.dataTransfer.files;
      if (files && files.length) handleFiles(files);
    });
  }

  // ---------- boot ----------
  window.__deliverApi = { loadDemo, handleFiles, loadSvgText, loadJsonText, loadSketchBuffer, loadFigBuffer, selectNode, exportAll, exportOne, getSlices, mountCanvas, mountSvg };
  function init() {
    state.viewport = $('#viewport');
    bindEvents();
    renderProps();
    if (/[?&]demo=1/.test(location.search)) {
      loadDemo();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
