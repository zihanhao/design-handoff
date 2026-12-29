/* SVG engine: renders the SVG inline (native DOM) for pixel-accurate preview and
   exports top-level elements by re-serializing a standalone <svg>. */
(function () {
  const DH = (window.DH = window.DH || {});
  const U = DH.util;
  const NS = 'http://www.w3.org/2000/svg';

  const NON_GRAPHIC = new Set([
    'defs', 'style', 'title', 'desc', 'metadata', 'clippath', 'mask', 'lineargradient', 'radialgradient',
    'pattern', 'filter', 'symbol', 'script', 'marker', 'lineargradient', 'feblend', 'fegaussianblur',
  ]);
  const GROUP_TAGS = new Set(['g', 'a', 'switch', 'use']);

  class SvgView {
    constructor(viewport, opts) {
      this.opts = opts || {};
      this.viewport = viewport;
      this.wrapper = document.createElement('div');
      this.wrapper.className = 'svg-stage';
      this.overlay = document.createElement('canvas');
      this.overlay.className = 'stage-canvas overlay';
      viewport.appendChild(this.wrapper);
      viewport.appendChild(this.overlay);
      this.octx = this.overlay.getContext('2d');
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.vw = 0; this.vh = 0;
      this.zoom = 1; this.pan = { x: 0, y: 0 };
      this.tree = []; this.topEls = []; this.map = new Map();
      this.artIndex = 0; this.root = null; this.vb = { x: 0, y: 0, w: 0, h: 0 };
      this.selId = null; this.hoverId = null;
      this.space = false; this._pan = null; this._suppressClick = false;

      this._onClick = this._onClick.bind(this);
      this._onRootMove = this._onRootMove.bind(this);
      this._onRootLeave = this._onRootLeave.bind(this);
      this._onWheel = this._onWheel.bind(this);
      this._onDown = this._onDown.bind(this);
      this._onMoveWin = this._onMoveWin.bind(this);
      this._onUpWin = this._onUpWin.bind(this);
      this._onKeyDown = (e) => {
        if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) {
          this.space = true; this.viewport.style.cursor = 'grab'; e.preventDefault();
        }
      };
      this._onKeyUp = (e) => { if (e.code === 'Space') { this.space = false; if (!this._pan) this.viewport.style.cursor = ''; } };

      this.viewport.addEventListener('wheel', this._onWheel, { passive: false });
      this.viewport.addEventListener('pointerdown', this._onDown);
      window.addEventListener('pointermove', this._onMoveWin);
      window.addEventListener('pointerup', this._onUpWin);
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);

      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(viewport);
      this._resize();
    }

    destroy() {
      this._ro.disconnect();
      this.viewport.removeEventListener('wheel', this._onWheel);
      this.viewport.removeEventListener('pointerdown', this._onDown);
      window.removeEventListener('pointermove', this._onMoveWin);
      window.removeEventListener('pointerup', this._onUpWin);
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      this.wrapper.remove();
      this.overlay.remove();
    }

    load(svgText) {
      const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      const err = parsed.querySelector('parsererror');
      const root = parsed.documentElement;
      if (err || !root || root.nodeName.toLowerCase() !== 'svg') {
        throw new Error('SVG 解析失败：文件内容不是有效的 SVG');
      }
      this.domRoot = document.importNode(root, true);
      const svg = this.domRoot;
      // viewBox / size
      let vbX = 0, vbY = 0, vbW = 0, vbH = 0;
      const vbAttr = svg.getAttribute('viewBox');
      if (vbAttr) {
        const p = vbAttr.trim().split(/[\s,]+/).map(Number);
        vbX = p[0] || 0; vbY = p[1] || 0; vbW = p[2] || 0; vbH = p[3] || 0;
      }
      if (!(vbW > 0 && vbH > 0)) {
        vbW = parseFloat(svg.getAttribute('width')) || 800;
        vbH = parseFloat(svg.getAttribute('height')) || 600;
        svg.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);
        vbX = 0; vbY = 0;
      }
      svg.setAttribute('width', vbW);
      svg.setAttribute('height', vbH);
      svg.style.display = 'block';
      svg.style.maxWidth = 'none';
      this.vb = { x: vbX, y: vbY, w: vbW, h: vbH };
      this.root = svg;
      this.map = new Map();

      this.wrapper.appendChild(svg);

      // assign data-dh-id to every graphic element (skip defs & text children)
      let i = 0;
      const walk = (el) => {
        const tag = el.tagName.toLowerCase();
        if (NON_GRAPHIC.has(tag)) return;
        if (!el.getAttribute('data-dh-id')) el.setAttribute('data-dh-id', 'g' + (++i));
        if (tag === 'text') return;
        for (const c of el.children) walk(c);
      };
      for (const c of svg.children) walk(c);

      this.topEls = [...svg.children].filter((el) => !NON_GRAPHIC.has(el.tagName.toLowerCase()));
      if (!this.topEls.length) throw new Error('SVG 中没有可显示的图形内容');
      this.tree = this.topEls.map((el) => this._buildNode(el, true));

      svg.addEventListener('click', this._onClick);
      svg.addEventListener('mousemove', this._onRootMove);
      svg.addEventListener('mouseleave', this._onRootLeave);

      this.artIndex = 0;
      this._resize();
      this.setArtboard(0, true);
    }

    _buildNode(el, isTop) {
      const tag = el.tagName.toLowerCase();
      const id = el.getAttribute('data-dh-id');
      let type = 'group';
      if (isTop) type = 'frame';
      else if (GROUP_TAGS.has(tag)) type = 'group';
      else if (tag === 'rect') type = 'rect';
      else if (tag === 'circle' || tag === 'ellipse') type = 'ellipse';
      else if (tag === 'text') type = 'text';
      else if (tag === 'image') type = 'image';
      else if (tag === 'line') type = 'line';
      else if (tag === 'path' || tag === 'polyline' || tag === 'polygon') type = 'path';

      const r = this._measure(el);
      const name = el.getAttribute('data-name') || el.id || (tag === 'g' ? `编组 ${id.slice(1)}` : tag);
      const node = {
        id, name, type, x: r.x, y: r.y, w: r.w, h: r.h, el, children: [], slice: false, isArtboard: isTop,
      };
      this.map.set(id, node);

      if (tag !== 'text') {
        for (const c of el.children) {
          const ct = c.tagName.toLowerCase();
          if (NON_GRAPHIC.has(ct)) continue;
          if (!c.getAttribute('data-dh-id')) continue;
          node.children.push(this._buildNode(c, false));
        }
      }
      return node;
    }

    _measure(el) {
      try {
        const b = el.getBBox();
        const m = el.getCTM();
        if (!m) return { x: 0, y: 0, w: 0, h: 0 };
        const pts = [
          [b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height],
        ].map(([x, y]) => { const p = this.root.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(m); });
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const x = Math.min(...xs), y = Math.min(...ys);
        return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      } catch (e) {
        return { x: 0, y: 0, w: 0, h: 0 };
      }
    }

    _resize() {
      const w = this.viewport.clientWidth || 0, h = this.viewport.clientHeight || 0;
      if (!w || !h) return;
      this.vw = w; this.vh = h;
      this.overlay.width = Math.round(w * this.dpr);
      this.overlay.height = Math.round(h * this.dpr);
      this.overlay.style.width = w + 'px';
      this.overlay.style.height = h + 'px';
      if (this.root) this._renderOverlay();
    }

    _applyTransform() {
      this.wrapper.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    }

    _screenRect(node) {
      return { x: this.pan.x + node.x * this.zoom, y: this.pan.y + node.y * this.zoom, w: node.w * this.zoom, h: node.h * this.zoom };
    }

    setArtboard(i, fit) {
      this.artIndex = i;
      this.topEls.forEach((el, idx) => { el.style.display = idx === i ? '' : 'none'; });
      this.selId = null; this.hoverId = null;
      if (fit) this.fit(); else { this._applyTransform(); this._renderOverlay(); }
    }

    fit() {
      const ab = this.tree[this.artIndex];
      if (!ab || !this.vw) return;
      const pad = 56;
      const z = U.clamp(Math.min((this.vw - pad * 2) / Math.max(ab.w, 1), (this.vh - pad * 2) / Math.max(ab.h, 1)), 0.02, 4);
      this.zoom = z;
      this.pan.x = (this.vw - ab.w * z) / 2 - ab.x * z;
      this.pan.y = (this.vh - ab.h * z) / 2 - ab.y * z;
      this._applyTransform();
      this._renderOverlay();
      if (this.opts.onZoom) this.opts.onZoom(this.zoom);
    }

    _zoomAt(z, mx, my) {
      const nz = U.clamp(z, 0.02, 32);
      const dx = (mx - this.pan.x) / this.zoom, dy = (my - this.pan.y) / this.zoom;
      this.zoom = nz;
      this.pan.x = mx - dx * nz;
      this.pan.y = my - dy * nz;
      this._applyTransform();
      this._renderOverlay();
      if (this.opts.onZoom) this.opts.onZoom(this.zoom);
    }
    zoomBy(f) { this._zoomAt(this.zoom * f, this.vw / 2, this.vh / 2); }
    setZoom(z) { this._zoomAt(z, this.vw / 2, this.vh / 2); }

    _renderOverlay() {
      const octx = this.octx, dpr = this.dpr, vw = this.vw, vh = this.vh;
      if (!vw || !vh) return;
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, vw, vh);
      const sel = this.selId ? this.map.get(this.selId) : null;
      const hov = this.hoverId ? this.map.get(this.hoverId) : null;
      DH.overlay.draw(octx, dpr, vw, vh, {
        sel: sel ? { id: sel.id, rect: this._screenRect(sel), w: sel.w, h: sel.h } : null,
        hover: hov && sel && hov.id !== sel.id ? { id: hov.id, rect: this._screenRect(hov) } : null,
        zoom: this.zoom,
      });
    }

    // ---------- interaction ----------
    _closest(target) {
      let el = target;
      while (el && el.getAttribute) {
        if (el === this.root) return null;
        if (el.getAttribute('data-dh-id')) return el;
        el = el.parentNode;
      }
      return null;
    }
    _onClick(e) {
      if (this._suppressClick) return;
      const el = this._closest(e.target);
      const id = el ? el.getAttribute('data-dh-id') : null;
      if (id && this.map.has(id)) {
        this.selId = id;
        this._renderOverlay();
        if (this.opts.onSelect) this.opts.onSelect(id);
      } else {
        const ab = this.tree[this.artIndex];
        if (ab) {
          this.selId = ab.id;
          this._renderOverlay();
          if (this.opts.onSelect) this.opts.onSelect(ab.id);
        }
      }
    }
    _onRootMove(e) {
      if (this._pan) return;
      const el = this._closest(e.target);
      const id = el ? el.getAttribute('data-dh-id') : null;
      const next = id && this.map.has(id) ? id : null;
      if (next === this.hoverId) return;
      this.hoverId = next;
      this._renderOverlay();
      if (this.opts.onHover) this.opts.onHover(next);
    }
    _onRootLeave() {
      if (this.hoverId != null) {
        this.hoverId = null;
        this._renderOverlay();
        if (this.opts.onHover) this.opts.onHover(null);
      }
    }
    _onWheel(e) {
      if (!this.root) return;
      e.preventDefault();
      const r = this.viewport.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) {
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this._zoomAt(this.zoom * Math.exp(-dy * 0.0022), mx, my);
      } else {
        this.pan.x -= e.deltaX;
        this.pan.y -= e.deltaY;
        this._applyTransform();
        this._renderOverlay();
      }
    }
    _onDown(e) {
      if (!(e.button === 1 || this.space)) return;
      this._pan = { sx: e.clientX, sy: e.clientY, px: this.pan.x, py: this.pan.y, moved: false };
      try { this.viewport.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      this.viewport.style.cursor = 'grabbing';
      e.preventDefault();
    }
    _onMoveWin(e) {
      if (!this._pan) return;
      const dx = e.clientX - this._pan.sx, dy = e.clientY - this._pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 2) this._pan.moved = true;
      this.pan.x = this._pan.px + dx;
      this.pan.y = this._pan.py + dy;
      this._applyTransform();
      this._renderOverlay();
    }
    _onUpWin(e) {
      if (!this._pan) return;
      const moved = this._pan.moved;
      this._pan = null;
      this.viewport.style.cursor = this.space ? 'grab' : '';
      try { this.viewport.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
      if (moved) {
        this._suppressClick = true;
        setTimeout(() => { this._suppressClick = false; }, 0);
      }
    }

    // ---------- public API ----------
    select(id) {
      const nid = id || null;
      if (this.selId === nid) return;
      this.selId = nid;
      this._renderOverlay();
    }
    setHover(id) {
      const nid = id || null;
      if (this.hoverId === nid) return;
      this.hoverId = nid;
      this._renderOverlay();
    }
    getRect(id) {
      const n = this.map.get(id);
      return n ? { x: n.x, y: n.y, w: n.w, h: n.h } : null;
    }
    find(id) { return this.map.get(id) || null; }

    getInfo(id) {
      const node = this.map.get(id);
      if (!node) return null;
      const el = node.el;
      const cs = getComputedStyle(el);
      const tag = el.tagName.toLowerCase();
      const isShape = !['g', 'svg', 'a', 'switch', 'symbol', 'use'].includes(tag);
      const fills = [], borders = [], shadows = [];
      if (isShape) {
        if (tag !== 'text') {
          const fillRaw = (cs.fill || '').trim();
          if (fillRaw && fillRaw !== 'none' && fillRaw !== 'transparent' && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(fillRaw)) {
            if (/^url\(/.test(fillRaw)) {
              const gm = /^url\(["']?#([^)"']+)["']?\)$/.exec(fillRaw);
              let stops = [], isRadial = false;
              if (gm) {
                let gEl = null;
                try { gEl = this.root.querySelector('[id="' + gm[1].replace(/"/g, '\\"') + '"]'); } catch (e) { gEl = null; }
                if (gEl) {
                  isRadial = /radialgradient/i.test(gEl.tagName);
                  stops = [...gEl.querySelectorAll('stop')].map((s) => {
                    const sst = getComputedStyle(s);
                    const sc = U.parseCssColor(sst.stopColor) || { r: 0, g: 0, b: 0, a: 1 };
                    const op = parseFloat(sst.stopOpacity);
                    const off = s.getAttribute('offset') || '0';
                    const pos = off.indexOf('%') >= 0 ? parseFloat(off) / 100 : (parseFloat(off) || 0);
                    return { pos, color: { r: sc.r, g: sc.g, b: sc.b, a: sc.a * (isNaN(op) ? 1 : op) } };
                  });
                }
              }
              const gInfo = { grad: isRadial ? 'radial' : 'linear', from: { x: 0.5, y: 0 }, to: { x: 0.5, y: 1 }, stops };
              fills.push({ kind: 'gradient', type: gInfo.grad, css: U.gradientCss(gInfo), stops: stops.map((s) => ({ hex: U.hexOf(s.color), alpha: s.color.a, pos: s.pos })) });
            } else {
              const c = U.parseCssColor(fillRaw);
              if (c) fills.push({ kind: 'solid', hex: U.hexOf(c), alpha: U.round(c.a * (parseFloat(cs.fillOpacity) || 1), 3) });
            }
          }
        }
        const strokeRaw = (cs.stroke || '').trim();
        const sw = parseFloat(cs.strokeWidth) || 0;
        if (strokeRaw && strokeRaw !== 'none' && sw > 0) {
          const c = U.parseCssColor(strokeRaw);
          if (c) borders.push({ hex: U.hexOf(c), alpha: U.round(c.a * (parseFloat(cs.strokeOpacity) || 1), 3), thickness: sw, position: 'center' });
        }
        const filt = cs.filter || el.getAttribute('filter') || '';
        const fm = /drop-shadow\(([^)]+)\)/i.exec(filt);
        if (fm) {
          const part = fm[1].trim();
          const cm = /(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/.exec(part);
          const nums = part.replace(cm ? cm[0] : '', '').trim().split(/\s+/).map(parseFloat).filter((n) => !isNaN(n));
          const col = cm ? U.parseCssColor(cm[0]) : { r: 0, g: 0, b: 0, a: 0.25 };
          shadows.push({ hex: col ? U.hexOf(col) : '#000000', alpha: col ? U.round(col.a, 3) : 0.25, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0, inner: false });
        }
      }
      let text = null;
      if (tag === 'text') {
        const anchor = cs.textAnchor || 'start';
        const align = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
        const weightRaw = String(cs.fontWeight || '400');
        const fontWeight = /^\d+$/.test(weightRaw) ? +weightRaw : (weightRaw === 'bold' ? 700 : 400);
        const fillC = U.parseCssColor(cs.fill) || { r: 0, g: 0, b: 0, a: 1 };
        const ls = parseFloat(cs.letterSpacing);
        const lh = parseFloat(cs.lineHeight);
        text = {
          content: el.textContent || '',
          fontFamily: (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim(),
          fontSize: parseFloat(cs.fontSize) || 0,
          fontWeight,
          italic: cs.fontStyle === 'italic',
          lineHeight: isNaN(lh) ? 0 : lh,
          letterSpacing: isNaN(ls) ? 0 : ls,
          align,
          hex: U.hexOf(fillC),
          alpha: U.round(fillC.a * (parseFloat(cs.fillOpacity) || 1), 3),
        };
      }
      let radius = 0;
      if (tag === 'rect') {
        radius = parseFloat(el.getAttribute('rx') || el.getAttribute('ry') || cs.rx) || 0;
      }
      const op = parseFloat(cs.opacity);
      const info = {
        id: node.id, name: node.name, type: node.type, typeLabel: U.TYPE_LABELS[node.type] || node.type,
        isArtboard: !!node.isArtboard,
        box: {
          x: U.round(node.x, 2), y: U.round(node.y, 2), w: U.round(node.w, 2), h: U.round(node.h, 2),
          rotation: 0, opacity: isNaN(op) ? 1 : U.round(op, 2),
        },
        radius, fills, borders, shadows, text,
      };
      info.css = U.buildCss(info);
      return info;
    }

    _buildStandalone(node) {
      const out = document.createElementNS(NS, 'svg');
      out.setAttribute('xmlns', NS);
      const vx = node.x + this.vb.x, vy = node.y + this.vb.y;
      const w = U.round(node.w, 2), h = U.round(node.h, 2);
      out.setAttribute('width', w);
      out.setAttribute('height', h);
      out.setAttribute('viewBox', `${U.round(vx, 2)} ${U.round(vy, 2)} ${w} ${h}`);
      for (const a of this.root.attributes) {
        const nm = a.name.toLowerCase();
        if (['width', 'height', 'viewbox', 'id', 'style', 'class', 'x', 'y', 'xmlns'].includes(nm)) continue;
        if (nm.startsWith('on')) continue;
        out.setAttribute(a.name, a.value);
      }
      for (const child of this.root.children) {
        const t = child.tagName.toLowerCase();
        if (NON_GRAPHIC.has(t)) out.appendChild(child.cloneNode(true));
      }
      const clone = node.el.cloneNode(true);
      if (clone.style) clone.style.removeProperty('display');
      clone.removeAttribute('data-dh-id');
      out.appendChild(clone);
      return out;
    }

    async exportNode(id, opts) {
      opts = opts || {};
      const scale = +opts.scale || 1;
      const format = opts.format === 'jpg' ? 'jpg' : opts.format === 'webp' ? 'webp' : opts.format === 'svg' ? 'svg' : 'png';
      const node = this.map.get(id);
      if (!node) throw new Error('未找到要导出的图层');
      if (node.el.parentNode !== this.root) throw new Error('SVG 模式目前仅支持对顶层图层 / 编组导出切图');
      if (!(node.w > 0 && node.h > 0)) throw new Error('该图层尺寸为 0，无法导出');
      const svgStr = new XMLSerializer().serializeToString(this._buildStandalone(node));
      if (format === 'svg') {
        return { blob: new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), width: Math.round(node.w), height: Math.round(node.h), ext: 'svg' };
      }
      const w = Math.max(1, Math.round(node.w * scale)), h = Math.max(1, Math.round(node.h * scale));
      const url = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }));
      let img;
      try {
        img = await new Promise((res, rej) => {
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = () => rej(new Error('SVG 光栅化失败（可能引用了外部图片或字体）'));
          i.src = url;
        });
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (format === 'jpg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('画布导出失败（浏览器可能不支持该格式）')), U.mimeOf(format), (format === 'jpg' || format === 'webp') ? 0.92 : undefined));
      return { blob, width: w, height: h, ext: U.extOf(format) };
    }
  }

  DH.SvgView = SvgView;
})();
