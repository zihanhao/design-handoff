/* Canvas renderer + interaction for Sketch / Figma-IR documents. */
(function () {
  const DH = (window.DH = window.DH || {});
  const U = DH.util;

  function infoOf(n) {
    const fills = (n.fills || []).map((f) => {
      if (f.type === 'solid') return { kind: 'solid', hex: U.hexOf(f.color), alpha: U.round(f.color.a, 3) };
      if (f.type === 'gradient') {
        return {
          kind: 'gradient', type: f.grad, css: U.gradientCss(f),
          stops: (f.stops || []).map((s) => ({ hex: U.hexOf(s.color), alpha: s.color.a, pos: s.pos })),
        };
      }
      return { kind: 'image', label: '图片填充' };
    });
    const borders = (n.borders || []).map((b) => ({ hex: U.hexOf(b.color), alpha: U.round(b.color.a, 3), thickness: b.thickness, position: b.position }));
    const shadows = (n.shadows || []).map((s) => ({ hex: U.hexOf(s.color), alpha: U.round(s.color.a, 3), x: s.x, y: s.y, blur: s.blur, spread: s.spread, inner: !!s.inner }));
    let text = null;
    if (n.text) {
      const t = n.text;
      text = {
        content: t.content, fontFamily: t.fontFamily, fontSize: t.fontSize, fontWeight: t.fontWeight,
        italic: !!t.italic, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing, align: t.align,
        hex: U.hexOf(t.color), alpha: U.round(t.color.a, 3),
      };
    }
    const info = {
      id: n.id, name: n.name, type: n.type,
      typeLabel: U.TYPE_LABELS[n.type] || '图层',
      isArtboard: !!n.isArtboard,
      box: {
        x: U.round(n.x, 1), y: U.round(n.y, 1), w: U.round(n.w, 1), h: U.round(n.h, 1),
        rotation: U.round(n.rotation || 0, 1), opacity: U.round(n.opacity == null ? 1 : n.opacity, 2),
      },
      radius: n.radius || [0, 0, 0, 0], fills, borders, shadows, text,
    };
    info.css = U.buildCss(info);
    return info;
  }

  class CanvasView {
    constructor(viewport, opts) {
      this.opts = opts || {};
      this.viewport = viewport;
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'stage-canvas';
      viewport.appendChild(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.vw = 0; this.vh = 0;
      this.zoom = 1; this.pan = { x: 0, y: 0 };
      this.tree = []; this.root = null; this.images = new Map(); this._nodeMap = new Map();
      this.selId = null; this.hoverId = null;
      this.panning = null; this.space = false;

      this._onDown = this._onDown.bind(this);
      this._onMove = this._onMove.bind(this);
      this._onUp = this._onUp.bind(this);
      this._onLeave = this._onLeave.bind(this);
      this._onWheel = this._onWheel.bind(this);
      this._onKeyDown = (e) => {
        if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) {
          this.space = true; this.canvas.style.cursor = 'grab'; e.preventDefault();
        }
      };
      this._onKeyUp = (e) => {
        if (e.code === 'Space') { this.space = false; if (!this.panning) this.canvas.style.cursor = 'default'; }
      };

      this.canvas.addEventListener('pointerdown', this._onDown);
      this.canvas.addEventListener('pointermove', this._onMove);
      this.canvas.addEventListener('pointerup', this._onUp);
      this.canvas.addEventListener('pointerleave', this._onLeave);
      this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);

      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(viewport);
      this._resize();
    }

    destroy() {
      this._ro.disconnect();
      this.canvas.removeEventListener('pointerdown', this._onDown);
      this.canvas.removeEventListener('pointermove', this._onMove);
      this.canvas.removeEventListener('pointerup', this._onUp);
      this.canvas.removeEventListener('pointerleave', this._onLeave);
      this.canvas.removeEventListener('wheel', this._onWheel);
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      this.canvas.remove();
    }

    async load(doc) {
      this.doc = doc;
      this.images = new Map();
      const imgs = doc.images || new Map();
      await Promise.all([...imgs].map(async ([k, blob]) => {
        try {
          if (typeof createImageBitmap === 'function') {
            this.images.set(k, await createImageBitmap(blob));
          } else {
            const url = URL.createObjectURL(blob);
            const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => { URL.revokeObjectURL(url); res(i); }; i.onerror = rej; i.src = url; });
            this.images.set(k, img);
          }
        } catch (e) { /* ignore undecodable image */ }
      }));
      this.tree = doc.artboards;
      this._nodeMap = new Map();
      for (const ab of this.tree) U.walk(ab, (n) => this._nodeMap.set(n.id, n));
      this.artIndex = 0;
      this.setArtboard(0, true);
    }

    _resize() {
      const w = this.viewport.clientWidth || 0, h = this.viewport.clientHeight || 0;
      if (!w || !h) return;
      this.vw = w; this.vh = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      if (this.root) this.render();
    }

    setArtboard(i, fit) {
      this.root = this.tree[i] || null;
      this.selId = null; this.hoverId = null;
      if (!this.root) { this.render(); return; }
      if (fit) this.fit(); else this.render();
    }

    toScreenRect(n) {
      return { x: this.pan.x + n.x * this.zoom, y: this.pan.y + n.y * this.zoom, w: n.w * this.zoom, h: n.h * this.zoom };
    }

    fit() {
      const root = this.root;
      if (!root || !this.vw) return;
      const pad = 56;
      const z = U.clamp(Math.min((this.vw - pad * 2) / Math.max(root.w, 1), (this.vh - pad * 2) / Math.max(root.h, 1)), 0.04, 4);
      this.zoom = z;
      this.pan.x = (this.vw - root.w * z) / 2 - root.x * z;
      this.pan.y = (this.vh - root.h * z) / 2 - root.y * z;
      this.render();
      if (this.opts.onZoom) this.opts.onZoom(this.zoom);
    }

    _zoomAt(z, mx, my) {
      const nz = U.clamp(z, 0.04, 24);
      const dx = (mx - this.pan.x) / this.zoom, dy = (my - this.pan.y) / this.zoom;
      this.zoom = nz;
      this.pan.x = mx - dx * nz;
      this.pan.y = my - dy * nz;
      this.render();
      if (this.opts.onZoom) this.opts.onZoom(this.zoom);
    }
    zoomBy(f) { this._zoomAt(this.zoom * f, this.vw / 2, this.vh / 2); }
    setZoom(z) { this._zoomAt(z, this.vw / 2, this.vh / 2); }

    // ---------- rendering ----------
    render() {
      const ctx = this.ctx, dpr = this.dpr, vw = this.vw, vh = this.vh;
      if (!vw || !vh) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, vw, vh);
      const root = this.root;
      if (!root) return;

      ctx.save();
      ctx.translate(this.pan.x, this.pan.y);
      ctx.scale(this.zoom, this.zoom);
      // soft plate under artboard
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
      ctx.fillStyle = '#0d1420';
      U.rrPath(ctx, root.x, root.y, root.w, root.h, 0); ctx.fill();
      ctx.restore();
      ctx.save();
      U.rrPath(ctx, root.x, root.y, root.w, root.h, 0);
      ctx.clip();
      this._drawNode(ctx, root, this.zoom * dpr);
      ctx.restore();
      ctx.restore();

      // thin frame border
      const pr = this.toScreenRect(root);
      ctx.save();
      ctx.strokeStyle = 'rgba(148,163,184,.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pr.x + 0.5, pr.y + 0.5, pr.w, pr.h);
      ctx.restore();

      // overlay
      const selN = this.selId ? this._nodeMap.get(this.selId) : null;
      const hovN = this.hoverId ? this._nodeMap.get(this.hoverId) : null;
      DH.overlay.draw(ctx, dpr, vw, vh, {
        sel: selN ? { id: selN.id, rect: this.toScreenRect(selN), w: selN.w, h: selN.h } : null,
        hover: hovN && selN && hovN.id !== selN.id ? { id: hovN.id, rect: this.toScreenRect(hovN) } : null,
        zoom: this.zoom,
      });
    }

    _drawNode(ctx, n, scale) {
      if (n.visible === false) return;
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (n.opacity == null ? 1 : n.opacity);
      const rot = n.rotation || 0;
      ctx.save();
      if (rot) {
        const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
        ctx.translate(cx, cy); ctx.rotate(rot * Math.PI / 180); ctx.translate(-cx, -cy);
      }
      if (n.type === 'text' && n.text) {
        this._drawText(ctx, n);
      } else {
        const hasVisual = (n.fills && n.fills.length) || (n.borders && n.borders.length);
        if (hasVisual) {
          this._drawShadows(ctx, n, scale);
          this._drawFills(ctx, n);
          this._drawBorders(ctx, n);
        }
      }
      ctx.restore();

      if (n.children && n.children.length) {
        const clipKids = n.clip && !n.isArtboard;
        if (clipKids) {
          ctx.save();
          U.shapePath(ctx, n, 0);
          ctx.clip();
          for (const c of n.children) this._drawNode(ctx, c, scale);
          ctx.restore();
        } else {
          for (const c of n.children) this._drawNode(ctx, c, scale);
        }
      }
      ctx.globalAlpha = alpha;
    }

    _drawShadows(ctx, n, scale) {
      for (const sh of n.shadows || []) {
        if (sh.inner) continue;
        ctx.save();
        ctx.shadowColor = U.rgbaStr(sh.color);
        ctx.shadowBlur = Math.max(0, (sh.blur || 0) * scale);
        ctx.shadowOffsetX = (sh.x || 0) * scale;
        ctx.shadowOffsetY = (sh.y || 0) * scale;
        ctx.fillStyle = '#000';
        U.shapePath(ctx, n, -(sh.spread || 0));
        ctx.fill();
        ctx.restore();
      }
    }

    _drawFills(ctx, n) {
      for (const f of n.fills || []) {
        if (f.type === 'solid') {
          U.shapePath(ctx, n, 0);
          ctx.fillStyle = U.rgbaStr(f.color);
          ctx.fill();
        } else if (f.type === 'gradient') {
          U.shapePath(ctx, n, 0);
          const fx = n.x + (f.from ? f.from.x : 0.5) * n.w, fy = n.y + (f.from ? f.from.y : 0) * n.h;
          const tx = n.x + (f.to ? f.to.x : 0.5) * n.w, ty = n.y + (f.to ? f.to.y : 1) * n.h;
          let g;
          if (f.grad === 'radial') {
            const r = Math.max(1, Math.hypot(tx - fx, ty - fy));
            g = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
          } else {
            g = ctx.createLinearGradient(fx, fy, tx, ty);
          }
          for (const s of f.stops || []) g.addColorStop(U.clamp(s.pos || 0, 0, 1), U.rgbaStr(s.color));
          ctx.fillStyle = g;
          ctx.fill();
        } else if (f.type === 'image') {
          const img = f.ref ? this.images.get(f.ref) : null;
          U.shapePath(ctx, n, 0);
          if (img) {
            ctx.save();
            ctx.clip();
            ctx.drawImage(img, n.x, n.y, n.w, n.h);
            ctx.restore();
          } else {
            ctx.fillStyle = 'rgba(148,163,184,.16)';
            ctx.fill();
          }
        }
      }
    }

    _drawBorders(ctx, n) {
      for (const b of n.borders || []) {
        const t = b.thickness || 0;
        if (!(t > 0)) continue;
        let inset = 0;
        if (b.position === 'inside') inset = t / 2;
        else if (b.position === 'outside') inset = -t / 2;
        if (n.type !== 'path') {
          if (n.w - inset * 2 <= 0 || n.h - inset * 2 <= 0) continue;
          U.shapePath(ctx, n, inset);
        } else {
          U.shapePath(ctx, n, 0);
        }
        ctx.lineWidth = t;
        ctx.strokeStyle = U.rgbaStr(b.color);
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
    }

    _drawText(ctx, n) {
      const t = n.text;
      const size = t.fontSize || 12;
      const lh = t.lineHeight > 0 ? t.lineHeight : size * 1.35;
      const weight = t.fontWeight || 400;
      ctx.font = `${t.italic ? 'italic ' : ''}${weight} ${size}px "${t.fontFamily || 'PingFang SC'}", "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif`;
      ctx.fillStyle = U.rgbaStr(t.color || { r: 1, g: 1, b: 1, a: 1 });
      ctx.textBaseline = 'alphabetic';
      const lines = String(t.content == null ? '' : t.content).split('\n');
      const align = t.align || 'left';
      const ls = t.letterSpacing || 0;
      let y = n.y + (lh - size) / 2 + size * 0.8;
      for (const line of lines) {
        const x = align === 'center' ? n.x + n.w / 2 : align === 'right' ? n.x + n.w : n.x;
        if (ls) {
          const chars = [...line];
          const widths = chars.map((c) => ctx.measureText(c).width);
          const total = widths.reduce((a, b) => a + b, 0) + ls * Math.max(0, chars.length - 1);
          let sx = align === 'center' ? n.x + (n.w - total) / 2 : align === 'right' ? n.x + n.w - total : n.x;
          ctx.textAlign = 'left';
          chars.forEach((c, i) => { ctx.fillText(c, sx, y); sx += widths[i] + ls; });
        } else {
          ctx.textAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
          ctx.fillText(line, x, y);
        }
        y += lh;
      }
    }

    // ---------- interaction ----------
    _pos(e) {
      const r = this.canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left - this.pan.x) / this.zoom, y: (e.clientY - r.top - this.pan.y) / this.zoom };
    }

    hitTest(px, py) {
      const root = this.root;
      if (!root) return null;
      const visit = (n) => {
        if (n.visible === false) return null;
        if (n.children && n.children.length) {
          for (let i = n.children.length - 1; i >= 0; i--) {
            const h = visit(n.children[i]);
            if (h) return h;
          }
        }
        let lx = px, ly = py;
        if (n.rotation) {
          const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
          const a = -n.rotation * Math.PI / 180;
          const dx = px - cx, dy = py - cy;
          lx = cx + dx * Math.cos(a) - dy * Math.sin(a);
          ly = cy + dx * Math.sin(a) + dy * Math.cos(a);
        }
        if (lx >= n.x && lx <= n.x + n.w && ly >= n.y && ly <= n.y + n.h) {
          if (n === root) return n;
          const hasVisual = (n.fills && n.fills.length) || (n.borders && n.borders.length) || n.type === 'text';
          return hasVisual ? n : null;
        }
        return null;
      };
      return visit(root);
    }

    _onDown(e) {
      if (!this.root) return;
      if (e.button === 1 || this.space) {
        this.panning = { sx: e.clientX, sy: e.clientY, px: this.pan.x, py: this.pan.y };
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        this.canvas.style.cursor = 'grabbing';
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;
      const p = this._pos(e);
      const hit = this.hitTest(p.x, p.y);
      const id = hit ? hit.id : null;
      this.selId = id;
      this.render();
      if (this.opts.onSelect) this.opts.onSelect(id);
    }

    _onMove(e) {
      if (this.panning) {
        this.pan.x = this.panning.px + (e.clientX - this.panning.sx);
        this.pan.y = this.panning.py + (e.clientY - this.panning.sy);
        this.render();
        return;
      }
      if (!this.root) return;
      const p = this._pos(e);
      const hit = this.hitTest(p.x, p.y);
      const id = hit && hit.id !== this.root.id ? hit.id : null;
      if (id !== this.hoverId) {
        this.hoverId = id;
        this.render();
        if (this.opts.onHover) this.opts.onHover(id);
      }
    }

    _onUp(e) {
      if (this.panning) {
        this.panning = null;
        try { this.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
        this.canvas.style.cursor = this.space ? 'grab' : 'default';
      }
    }

    _onLeave() {
      if (this.hoverId) {
        this.hoverId = null;
        this.render();
        if (this.opts.onHover) this.opts.onHover(null);
      }
    }

    _onWheel(e) {
      e.preventDefault();
      if (!this.root) return;
      const r = this.canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) {
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this._zoomAt(this.zoom * Math.exp(-dy * 0.0022), mx, my);
      } else {
        this.pan.x -= e.deltaX;
        this.pan.y -= e.deltaY;
        this.render();
      }
    }

    // ---------- public API used by the app ----------
    select(id) {
      const nid = id || null;
      if (this.selId === nid) return;
      this.selId = nid;
      this.render();
    }
    setHover(id) {
      const nid = id || null;
      if (this.hoverId === nid) return;
      this.hoverId = nid;
      this.render();
    }
    getInfo(id) {
      const n = this._nodeMap.get(id);
      return n ? infoOf(n) : null;
    }
    getRect(id) {
      const n = this._nodeMap.get(id);
      return n ? { x: n.x, y: n.y, w: n.w, h: n.h } : null;
    }
    find(id) { return this._nodeMap.get(id) || null; }

    async exportNode(id, opts) {
      opts = opts || {};
      const scale = +opts.scale || 1;
      const format = opts.format === 'jpg' || opts.format === 'webp' ? opts.format : 'png';
      const n = this._nodeMap.get(id);
      if (!n) throw new Error('未找到要导出的图层');
      const w = Math.max(1, Math.round(n.w * scale));
      const h = Math.max(1, Math.round(n.h * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (format === 'jpg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-n.x, -n.y);
      ctx.beginPath();
      ctx.rect(n.x, n.y, n.w, n.h);
      ctx.clip();
      this._drawNode(ctx, n, scale);
      ctx.restore();
      const mime = U.mimeOf(format);
      const blob = await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('画布导出失败（浏览器不支持该格式？）')), mime, (format === 'jpg' || format === 'webp') ? 0.92 : undefined));
      return { blob, width: w, height: h, ext: U.extOf(format) };
    }
  }

  DH.CanvasView = CanvasView;
})();
