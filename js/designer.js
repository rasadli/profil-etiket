/* "Etiket dizaynı" tab of the admin panel: an Excel-like editor for data.layout templates.
   Mounted by admin.js; edits S.data in place, so changes join the normal Publish / JSON export flow. */
'use strict';
(function (global) {
  const E = global.Etiket, esc = E.esc;
  const MM = 96 / 25.4;
  const MIN = 0.3; // smallest row/column, mm

  const D = { ctx: null, root: null, tplId: null, sel: null, anchor: null, undo: [], redo: [], lastKey: '', lastT: 0,
    fmtClip: null, grid: true, snap: true, sample: null, k: 8, drag: null };

  /* ---------- small helpers ---------- */
  const data = () => D.ctx.data();
  const tpls = () => data().layout.templates;
  const tpl = () => tpls().find((t) => t.id === D.tplId) || tpls().find((t) => t.id === data().layout.default) || tpls()[0];
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const r3 = (n) => Math.round(n * 1000) / 1000;
  const r4 = (n) => Math.round(n * 1e4) / 1e4;
  const colName = (i) => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  const nz = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const $ = (sel) => D.root.querySelector(sel);

  function geom(t) {
    const W = nz(t.width, 100), H = nz(t.height, 76), m = (t.margin || [0, 0, 0, 0]).map((x) => nz(x, 0));
    const bw = Array.isArray(t.border) ? Math.max(0, nz(t.border[0], 0)) : 0;
    const iw = W - m[1] - m[3] - 2 * bw, ih = H - m[0] - m[2] - 2 * bw;
    const scale = (a, total) => { const s = a.reduce((x, y) => x + nz(y, 0), 0) || 1; return a.map((x) => (nz(x, 0) / s) * total); };
    const cols = scale(t.cols, iw), rows = scale(t.rows, ih);
    const edges = (a) => a.reduce((acc, x) => (acc.push(acc[acc.length - 1] + x), acc), [0]);
    return { W, H, m, bw, iw, ih, cols, rows, cx: edges(cols), ry: edges(rows), x0: m[3] + bw, y0: m[0] + bw };
  }
  function occupancy(t) {
    const g = t.rows.map(() => t.cols.map(() => -1));
    t.cells.forEach((c, i) => {
      for (let r = c.r; r < c.r + (c.rs || 1); r++) for (let k = c.c; k < c.c + (c.cs || 1); k++) if (g[r] && g[r][k] !== undefined) g[r][k] = i;
    });
    return g;
  }
  // grow a rectangle until no merged cell sticks out of it (like Excel)
  function expand(t, s) {
    let { r0, c0, r1, c1 } = s, changed = true;
    while (changed) {
      changed = false;
      for (const c of t.cells) {
        const cr1 = c.r + (c.rs || 1) - 1, cc1 = c.c + (c.cs || 1) - 1;
        if (c.r <= r1 && cr1 >= r0 && c.c <= c1 && cc1 >= c0) {
          if (c.r < r0) { r0 = c.r; changed = true; } if (cr1 > r1) { r1 = cr1; changed = true; }
          if (c.c < c0) { c0 = c.c; changed = true; } if (cc1 > c1) { c1 = cc1; changed = true; }
        }
      }
    }
    return { r0, c0, r1, c1 };
  }
  const inSel = (c, s) => c.r >= s.r0 && c.c >= s.c0 && c.r + (c.rs || 1) - 1 <= s.r1 && c.c + (c.cs || 1) - 1 <= s.c1;
  function selCells(t, s = D.sel) { return s ? t.cells.filter((c) => inSel(c, s)) : []; }
  function primary(t) {
    const cs = selCells(t);
    return cs.sort((a, b) => a.r - b.r || a.c - b.c)[0] || null;
  }
  // make sure every slot of the selection belongs to a cell (formatting an empty slot creates a cell)
  function fillSel(t) {
    const g = occupancy(t);
    for (let r = D.sel.r0; r <= D.sel.r1; r++) for (let c = D.sel.c0; c <= D.sel.c1; c++) {
      if (g[r][c] === -1) { t.cells.push({ r, c, content: { type: 'empty' }, style: {} }); g[r][c] = t.cells.length - 1; }
    }
    return selCells(t);
  }
  function setSel(s, anchor) {
    const t = tpl();
    const lim = (v, n) => Math.max(0, Math.min(n - 1, v));
    s = { r0: lim(Math.min(s.r0, s.r1), t.rows.length), r1: lim(Math.max(s.r0, s.r1), t.rows.length), c0: lim(Math.min(s.c0, s.c1), t.cols.length), c1: lim(Math.max(s.c0, s.c1), t.cols.length) };
    D.sel = expand(t, s);
    if (anchor) D.anchor = anchor;
  }

  /* ---------- undo / redo ---------- */
  const snapshot = () => JSON.stringify({ layout: data().layout, series: data().series.map((s) => s.layout || '') });
  function restore(str) {
    const o = JSON.parse(str);
    data().layout = o.layout;
    data().series.forEach((s, i) => { if (o.series[i]) s.layout = o.series[i]; else delete s.layout; });
    if (!tpls().some((t) => t.id === D.tplId)) D.tplId = data().layout.default;
    if (D.sel) setSel(D.sel);
  }
  /* Every change goes through here. Changes with the same key within 1.2 s are one undo step (typing, dragging). */
  function mutate(key, fn, opts = {}) {
    const now = Date.now();
    if (key !== D.lastKey || now - D.lastT > 1200 || !key) { D.undo.push(snapshot()); if (D.undo.length > 100) D.undo.shift(); D.redo = []; }
    D.lastKey = key; D.lastT = now;
    const res = fn(tpl());
    D.ctx.changed();
    if (opts.props === false) drawCanvas(); else drawAll();
    return res;
  }
  function undo() { if (!D.undo.length) return; D.redo.push(snapshot()); restore(D.undo.pop()); D.lastKey = ''; D.ctx.changed(); drawAll(); }
  function redo() { if (!D.redo.length) return; D.undo.push(snapshot()); restore(D.redo.pop()); D.lastKey = ''; D.ctx.changed(); drawAll(); }

  /* ---------- structure operations ---------- */
  function merge() {
    mutate('', (t) => {
      const s = D.sel, inside = selCells(t, s);
      const keep = inside.sort((a, b) => a.r - b.r || a.c - b.c).find((c) => c.content && c.content.type !== 'empty') || inside[0]
        || { content: { type: 'empty' }, style: {} };
      t.cells = t.cells.filter((c) => !inside.includes(c));
      const cell = { ...keep, r: s.r0, c: s.c0 };
      delete cell.rs; delete cell.cs;
      if (s.r1 > s.r0) cell.rs = s.r1 - s.r0 + 1; if (s.c1 > s.c0) cell.cs = s.c1 - s.c0 + 1;
      t.cells.push(cell);
    });
  }
  function unmerge() { mutate('', (t) => { selCells(t).forEach((c) => { delete c.rs; delete c.cs; }); setSel(D.sel); }); }
  function insert(axis, before) {
    mutate('', (t) => {
      const g = geom(t), isRow = axis === 'row';
      const sizes = isRow ? g.rows : g.cols, i = isRow ? (before ? D.sel.r0 : D.sel.r1) : (before ? D.sel.c0 : D.sel.c1);
      const half = sizes[i] / 2; sizes[i] = half;
      const at = before ? i : i + 1;
      sizes.splice(at, 0, half);
      if (isRow) t.rows = sizes.map(r4); else t.cols = sizes.map(r4);
      const P = isRow ? 'r' : 'c', SP = isRow ? 'rs' : 'cs';
      for (const c of t.cells) {
        if (c[P] >= at) c[P]++;
        else if (c[P] + (c[SP] || 1) > at) c[SP] = (c[SP] || 1) + 1;
      }
      if (isRow) { if (at <= D.sel.r0) { D.sel.r0++; D.sel.r1++; } } else if (at <= D.sel.c0) { D.sel.c0++; D.sel.c1++; }
      setSel(D.sel);
    });
  }
  function remove(axis) {
    const t = tpl(), isRow = axis === 'row';
    const a = isRow ? D.sel.r0 : D.sel.c0, b = isRow ? D.sel.r1 : D.sel.c1, n = isRow ? t.rows.length : t.cols.length;
    if (b - a + 1 >= n) { D.ctx.msg(isRow ? 'Bütün sətirləri silmək olmaz.' : 'Bütün sütunları silmək olmaz.'); return; }
    mutate('', (t) => {
      const g = geom(t);
      const sizes = isRow ? g.rows : g.cols;
      const P = isRow ? 'r' : 'c', SP = isRow ? 'rs' : 'cs';
      for (let i = b; i >= a; i--) {
        const give = sizes[i]; sizes.splice(i, 1);
        if (i > 0) sizes[i - 1] += give; else sizes[0] += give;
        t.cells = t.cells.filter((c) => !(c[P] === i && (c[SP] || 1) === 1));
        for (const c of t.cells) {
          const end = c[P] + (c[SP] || 1);
          if (c[P] > i) c[P]--;
          else if (end > i) { c[SP] = (c[SP] || 1) - 1; if (c[SP] <= 1) delete c[SP]; }
        }
      }
      if (isRow) t.rows = sizes.map(r4); else t.cols = sizes.map(r4);
      const nr = t.rows.length, nc = t.cols.length;
      setSel(isRow ? { r0: Math.min(a, nr - 1), r1: Math.min(a, nr - 1), c0: D.sel.c0, c1: D.sel.c1 } : { r0: D.sel.r0, r1: D.sel.r1, c0: Math.min(a, nc - 1), c1: Math.min(a, nc - 1) });
    });
  }
  /* Set one row/column to an exact size; the difference is taken from the next one (or the previous one for the last). */
  function setTrack(axis, i, mm) {
    mutate(axis + 'size' + i, (t) => {
      const g = geom(t), sizes = axis === 'row' ? g.rows : g.cols;
      const j = i + 1 < sizes.length ? i + 1 : i - 1; if (j < 0) return;
      const total = sizes[i] + sizes[j];
      const v = Math.max(MIN, Math.min(total - MIN, mm));
      sizes[i] = v; sizes[j] = total - v;
      if (axis === 'row') t.rows = sizes.map(r4); else t.cols = sizes.map(r4);
    }, { props: false });
  }

  /* ---------- style / content application ---------- */
  function setStyle(key, prop, val) {
    mutate(key, (t) => {
      for (const c of fillSel(t)) {
        c.style = c.style || {};
        if (val === undefined) delete c.style[prop]; else c.style[prop] = val;
      }
    }, { props: false });
  }
  function setBorder(sideKey, idx, val) {
    mutate('bd' + sideKey + idx, (t) => {
      const base = (t.base && t.base.bd) || {};
      for (const c of fillSel(t)) {
        c.style = c.style || {}; const bd = { ...(c.style.bd || {}) };
        const cur = Array.isArray(bd[sideKey]) ? bd[sideKey].slice() : (bd[sideKey] === undefined && Array.isArray(base[sideKey]) ? base[sideKey].slice() : [0.2, 'solid', '#000000']);
        if (idx === 'off') bd[sideKey] = 0;
        else { cur[idx] = val; bd[sideKey] = cur; }
        c.style.bd = bd;
      }
    }, { props: false });
  }
  function borderPreset(kind) {
    mutate('', (t) => {
      const s = D.sel, line = [nz($('#bdw')?.value, 0.2), $('#bds')?.value || 'solid', $('#bdc')?.value || '#000000'];
      for (const c of fillSel(t)) {
        c.style = c.style || {}; const bd = { ...(c.style.bd || {}) };
        const edge = { t: c.r === s.r0, b: c.r + (c.rs || 1) - 1 === s.r1, l: c.c === s.c0, r: c.c + (c.cs || 1) - 1 === s.c1 };
        for (const k of ['t', 'r', 'b', 'l']) {
          if (kind === 'none') bd[k] = 0;
          else if (kind === 'all') bd[k] = line.slice();
          else if (kind === 'outer' && edge[k]) bd[k] = line.slice();
        }
        c.style.bd = bd;
      }
    });
  }
  function setContent(fn) { mutate('content', (t) => { for (const c of fillSel(t)) { c.content = fn({ ...(c.content || {}) }); } }, { props: false }); }

  /* ---------- templates ---------- */
  function blankTemplate() {
    const d = E.defaultTemplate({});
    return { ...d, id: uid(), name: 'Yeni şablon', cols: [25, 25, 25, 24.5], rows: [18.875, 18.875, 18.875, 18.875], cells: [] };
  }
  function tplAction(a) {
    const L = data().layout, t = tpl();
    if (a === 'new' || a === 'dup') {
      mutate('', () => {
        const n = a === 'new' ? blankTemplate() : { ...clone(t), id: uid(), name: t.name + ' (surət)' };
        L.templates.push(n); D.tplId = n.id; D.sel = { r0: 0, c0: 0, r1: 0, c1: 0 }; setSel(D.sel);
      });
    } else if (a === 'del') {
      if (L.templates.length < 2) { D.ctx.msg('Yeganə şablonu silmək olmaz.'); return; }
      if (!confirm(`“${t.name}” şablonu silinsin?`)) return;
      mutate('', () => {
        L.templates = L.templates.filter((x) => x !== t);
        if (L.default === t.id) L.default = L.templates[0].id;
        data().series.forEach((s) => { if (s.layout === t.id) delete s.layout; });
        D.tplId = L.default; D.sel = { r0: 0, c0: 0, r1: 0, c1: 0 }; setSel(D.sel);
      });
    } else if (a === 'default') mutate('', () => { L.default = t.id; });
    else if (a === 'reset') {
      if (!confirm('Bu şablon standart etiket dizaynına qaytarılsın? (Geri almaq üçün Ctrl+Z)')) return;
      mutate('', (t) => {
        const d = E.defaultTemplate({ label: { width: t.width, height: t.height, highlightColor: t.highlight || undefined, highlight: !!t.highlight } });
        Object.keys(t).forEach((k) => { if (k !== 'id' && k !== 'name') delete t[k]; });
        Object.assign(t, { ...d, id: t.id, name: t.name });
        D.sel = { r0: 0, c0: 0, r1: 0, c1: 0 }; setSel(D.sel);
      });
    }
  }

  /* ---------- copy / paste format, clear ---------- */
  function copyFmt() { const p = primary(tpl()); D.fmtClip = clone((p && p.style) || {}); D.ctx.msg('Format kopyalandı. Xanaları seçib “Formatı yapışdır” (Ctrl+Shift+V) basın.', 'ok'); drawToolbar(); }
  function pasteFmt() { if (!D.fmtClip) return; mutate('', (t) => { for (const c of fillSel(t)) c.style = clone(D.fmtClip); }); }
  function clearContent() { mutate('', (t) => { for (const c of selCells(t)) c.content = { type: 'empty' }; }); }

  /* ---------- rendering ---------- */
  function sampleValues() {
    const d = data();
    const p = d.profiles.find((x) => x.id === D.sample) || d.profiles.find((x) => x.image) || d.profiles[0] || {};
    D.sample = p.id;
    const st = { profileId: p.id, body: d.bodyColors[0]?.az, lamOut: d.laminations[1]?.az || d.laminations[0]?.az, lamIn: d.laminations[0]?.az,
      length: d.defaults?.length ?? 6, pieces: d.defaults?.pieces ?? 4, shift: d.shifts[0], date: new Date() };
    return { v: E.labelValues(d, st), p };
  }

  function mount(root, ctx) {
    D.ctx = ctx; D.root = root;
    if (!tpls().some((t) => t.id === D.tplId)) { D.tplId = data().layout.default; D.sel = null; }
    if (!D.sel) setSel({ r0: 0, c0: 0, r1: 0, c1: 0 }); else setSel(D.sel);
    root.innerHTML = `<div class="msg warn dz-small">Etiket dizayneri üçün daha geniş ekran lazımdır (ən azı 1100 piksel). Kompüterdə açın.</div>
      <div class="dz">
        <div class="dz-bar" id="dzBar"></div>
        <div class="dz-main">
          <div class="dz-stage" id="dzStage">
            <div class="dz-sheet" id="dzSheet">
              <div class="dz-corner"></div><div class="dz-ch" id="dzCh"></div>
              <div class="dz-rh" id="dzRh"></div>
              <div class="dz-canvas" id="dzCanvas" tabindex="0" aria-label="Etiket kətanı"><div class="dz-lab" id="dzLab"></div><div class="dz-ov" id="dzOv"></div></div>
            </div>
            <div class="dz-tip hidden" id="dzTip"></div>
            <p class="muted dz-help">Xananı seçmək üçün klikləyin; Shift+klik və ya sürüşdürmə ilə aralıq seçin. Sütun/sətir ölçüsünü başlıqlardakı sərhədi sürüşdürərək dəyişin. Ctrl+Z / Ctrl+Y — geri / irəli, Ctrl+Shift+C / V — formatı kopyala / yapışdır, Delete — məzmunu təmizlə.</p>
          </div>
          <aside class="dz-props" id="dzProps"></aside>
        </div>
      </div>`;
    bind();
    drawAll();
  }

  function drawAll() { if (!D.root || !D.root.isConnected) return; drawToolbar(); drawCanvas(); drawProps(); }

  function drawToolbar() {
    const L = data().layout, t = tpl(), d = data();
    const btn = (act, label, title, dis) => `<button type="button" data-dz="${act}" title="${esc(title || label)}"${dis ? ' disabled' : ''}>${label}</button>`;
    const multi = D.sel && (D.sel.r1 > D.sel.r0 || D.sel.c1 > D.sel.c0);
    const merged = selCells(t).some((c) => (c.rs || 1) > 1 || (c.cs || 1) > 1);
    $('#dzBar').innerHTML = `
      <div class="dz-grp"><label class="f" for="dzTpl">Şablon</label>
        <select id="dzTpl">${L.templates.map((x) => `<option value="${esc(x.id)}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}${x.id === L.default ? ' ★' : ''}</option>`).join('')}</select>
        ${btn('tpl-new', '+ Yeni', 'Boş şablon yarat')}${btn('tpl-dup', 'Surətini çıxar')}${btn('tpl-default', '★ Əsas et', 'Bu şablon bütün seriyalar üçün əsas olsun', t.id === L.default)}${btn('tpl-del', 'Sil', 'Şablonu sil', L.templates.length < 2)}${btn('tpl-reset', 'Standarta qaytar', 'Bu şablonu orijinal etiket dizaynına qaytar')}</div>
      <div class="dz-grp">${btn('undo', '↶', 'Geri al (Ctrl+Z)', !D.undo.length)}${btn('redo', '↷', 'İrəli (Ctrl+Y)', !D.redo.length)}
        ${btn('merge', 'Birləşdir', 'Seçilmiş xanaları birləşdir', !multi)}${btn('unmerge', 'Ayır', 'Birləşməni ləğv et', !merged)}
        ${btn('row-above', '+ Sətir ↑', 'Yuxarıya sətir əlavə et (seçilmiş sətir ikiyə bölünür)')}${btn('row-below', '+ Sətir ↓', 'Aşağıya sətir əlavə et')}
        ${btn('col-left', '+ Sütun ←', 'Sola sütun əlavə et (seçilmiş sütun ikiyə bölünür)')}${btn('col-right', '+ Sütun →', 'Sağa sütun əlavə et')}
        ${btn('row-del', '− Sətir', 'Seçilmiş sətirləri sil')}${btn('col-del', '− Sütun', 'Seçilmiş sütunları sil')}
        ${btn('fmt-copy', 'Formatı kopyala', 'Ctrl+Shift+C')}${btn('fmt-paste', 'Formatı yapışdır', 'Ctrl+Shift+V', !D.fmtClip)}</div>
      <div class="dz-grp"><label class="chk"><input type="checkbox" id="dzGrid"${D.grid ? ' checked' : ''}> Şəbəkə xətləri</label>
        <label class="chk"><input type="checkbox" id="dzSnap"${D.snap ? ' checked' : ''}> 0,5 mm-ə yapış</label>
        <label class="f" for="dzSample">Nümunə profil</label><select id="dzSample">${d.profiles.map((p) => `<option value="${esc(p.id)}"${p.id === D.sample ? ' selected' : ''}>${esc(p.az)}</option>`).join('')}</select></div>`;
  }

  function drawCanvas() {
    const t = tpl(), g = geom(t), { v, p } = sampleValues();
    const stage = $('#dzStage');
    const avail = Math.max(300, (stage.clientWidth || 800) - 56);
    D.k = Math.max(3, Math.min(12, avail / g.W));
    const k = D.k;
    const lab = $('#dzLab');
    lab.innerHTML = E.labelHTML(data(), v, D.ctx.imgSrc(p.image), D.ctx.imgSrc, t);
    const el = lab.firstElementChild; E.fitAll(el);
    el.style.transform = `scale(${k / MM})`;
    const cv = $('#dzCanvas');
    cv.style.width = g.W * k + 'px'; cv.style.height = g.H * k + 'px';
    // column / row headers
    $('#dzCh').style.width = g.W * k + 'px';
    $('#dzCh').innerHTML = g.cols.map((w, i) => `<div class="dz-hc${D.sel && i >= D.sel.c0 && i <= D.sel.c1 ? ' on' : ''}" data-col="${i}" style="left:${(g.x0 + g.cx[i]) * k}px;width:${w * k}px" title="${colName(i)}: ${r3(w)} mm">${w * k > 14 ? `<b>${colName(i)}</b>` : ''}${w * k > 30 ? `<span>${w.toFixed(1)}</span>` : ''}</div>`
      + (i < g.cols.length - 1 ? `<div class="dz-hcs" data-colsep="${i}" style="left:${(g.x0 + g.cx[i + 1]) * k - 4}px"></div>` : '')).join('');
    $('#dzRh').style.height = g.H * k + 'px';
    $('#dzRh').innerHTML = g.rows.map((h, i) => `<div class="dz-hr${D.sel && i >= D.sel.r0 && i <= D.sel.r1 ? ' on' : ''}" data-row="${i}" style="top:${(g.y0 + g.ry[i]) * k}px;height:${h * k}px" title="${i + 1}: ${r3(h)} mm"><b>${i + 1}</b>${h * k > 26 ? `<span>${h.toFixed(1)}</span>` : ''}</div>`
      + (i < g.rows.length - 1 ? `<div class="dz-hrs" data-rowsep="${i}" style="top:${(g.y0 + g.ry[i + 1]) * k - 4}px"></div>` : '')).join('');
    // overlay: grid lines + selection
    const lines = D.grid ? g.cx.slice(1, -1).map((x) => `<div class="dz-gv" style="left:${(g.x0 + x) * k}px;top:${g.y0 * k}px;height:${g.ih * k}px"></div>`).join('')
      + g.ry.slice(1, -1).map((y) => `<div class="dz-gh" style="top:${(g.y0 + y) * k}px;left:${g.x0 * k}px;width:${g.iw * k}px"></div>`).join('') : '';
    const s = D.sel;
    const selBox = s ? `<div class="dz-sel" style="left:${(g.x0 + g.cx[s.c0]) * k}px;top:${(g.y0 + g.ry[s.r0]) * k}px;width:${(g.cx[s.c1 + 1] - g.cx[s.c0]) * k}px;height:${(g.ry[s.r1 + 1] - g.ry[s.r0]) * k}px"></div>` : '';
    $('#dzOv').innerHTML = lines + selBox;
  }

  /* ---------- properties panel ---------- */
  const CAPS = () => D.ctx.captionNames;
  function drawProps() {
    const t = tpl(), g = geom(t), c = primary(t), base = t.base || {};
    const s = E.cellStyle(base, c && c.style), ct = (c && c.content) || { type: 'empty' };
    const typeVal = ct.type === 'image' ? 'image:' + (ct.src || 'profile') : ct.type;
    const sel = D.sel, nSel = (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1);
    const ref = `${colName(sel.c0)}${sel.r0 + 1}${nSel > 1 ? ':' + colName(sel.c1) + (sel.r1 + 1) : ''}`;
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`;
    const numIn = (id, val, step, lbl, extra = '') => `<div><label class="f" for="${id}">${lbl}</label><input id="${id}" type="number" step="${step}" value="${esc(val)}" ${extra}></div>`;
    const field = ct.type === 'field' ? E.FIELDS[ct.field] : null;
    const fillMode = s.fill === '@hl' ? 'hl' : s.fill ? 'color' : 'none';
    const sides = { t: 'Yuxarı', r: 'Sağ', b: 'Aşağı', l: 'Sol' };
    const bdRow = (k) => { const b = Array.isArray(s.bd?.[k]) && nz(s.bd[k][0], 0) > 0 ? s.bd[k] : null; return `<tr><td>${sides[k]}</td>
      <td><input type="checkbox" data-bdon="${k}"${b ? ' checked' : ''} aria-label="${sides[k]} haşiyə"></td>
      <td><input type="number" step="0.05" min="0.05" max="3" data-bdw="${k}" value="${b ? b[0] : 0.2}" aria-label="${sides[k]} qalınlıq"${b ? '' : ' disabled'}></td>
      <td><select data-bds="${k}" aria-label="${sides[k]} xətt növü"${b ? '' : ' disabled'}>${E.BSTYLES.map((x) => opt(x, { solid: 'düz', dashed: 'qırıq', dotted: 'nöqtəli', double: 'qoşa' }[x], b ? b[1] : 'solid')).join('')}</select></td>
      <td><input type="color" data-bdc="${k}" value="${esc(b ? b[2] : '#000000')}" aria-label="${sides[k]} rəng"${b ? '' : ' disabled'}></td></tr>`; };
    const pad = Array.isArray(s.pad) ? s.pad : [0, 0, 0, 0];
    const m = g.m, b = Array.isArray(t.border) ? t.border : [0, 'solid', '#000000'];
    const L = data().layout;
    const open = [...D.root.querySelectorAll('#dzProps details')].map((x) => x.open);
    if (open.length) D.open = open;
    $('#dzProps').innerHTML = `
      <details class="dz-sec" open><summary>Xana <b class="dz-ref">${esc(ref)}</b></summary>
        <div class="dz-two">${numIn('dzColW', r3(g.cols[sel.c0]).toFixed(2), 0.1, `Sütun ${colName(sel.c0)} eni, mm`, 'min="0.3"')}${numIn('dzRowH', r3(g.rows[sel.r0]).toFixed(2), 0.1, `Sətir ${sel.r0 + 1} hündürlüyü, mm`, 'min="0.3"')}</div>
        <p class="muted dz-note">Ölçü dəyişəndə fərq qonşu sütundan / sətirdən götürülür — etiketin ölçüsü dəyişmir.</p>
        <div><label class="f" for="dzType">Məzmun</label><select id="dzType">
          ${opt('empty', 'Boş', typeVal)}${opt('text', 'Sabit mətn', typeVal)}${opt('caption', 'Etiket mətni (AZ/EN)', typeVal)}${opt('field', 'Məlumat sahəsi', typeVal)}
          ${opt('image:profile', 'Profil şəkli', typeVal)}${opt('image:logo', 'Loqo', typeVal)}${opt('image:qr', 'QR kod', typeVal)}${opt('image:custom', 'Yüklənmiş şəkil', typeVal)}</select></div>
        ${ct.type === 'text' ? `<div><label class="f" for="dzText">Mətn</label><textarea id="dzText" rows="2">${esc(ct.text || '')}</textarea></div>` : ''}
        ${ct.type === 'caption' ? `<div class="dz-two"><div><label class="f" for="dzCap">Mətn</label><select id="dzCap">${Object.entries(CAPS()).map(([k2, n]) => opt(k2, n, ct.key)).join('')}</select></div>
          <div><label class="f" for="dzLang">Dil</label><select id="dzLang">${opt(0, 'Azərbaycanca', ct.lang ? 1 : 0)}${opt(1, 'İngiliscə', ct.lang ? 1 : 0)}</select></div></div>
          <p class="muted dz-note">Mətnin özü “Şirkət və etiket → Etiket mətnləri” bölməsində dəyişdirilir: “${esc(((data().captions || {})[ct.key] || [])[ct.lang ? 1 : 0] || '')}”.</p>` : ''}
        ${ct.type === 'field' ? `<div><label class="f" for="dzField">Sahə</label><select id="dzField">${Object.entries(E.FIELDS).map(([k2, f]) => opt(k2, f[0], ct.field)).join('')}</select></div>
          <div><label class="f" for="dzFmt">Format</label><input id="dzFmt" value="${esc(ct.fmt ?? '')}" placeholder="${esc(field && field[2] ? field[2] : '@')}" spellcheck="false"></div>
          <p class="muted dz-note">${field && field[1] === 'number' ? 'Rəqəm: 0, 0.0, 0.00, #,##0. Mətn dırnaqda: 0.0"m", 0 "kq". Boş qalsa standart format.'
            : field && field[1] === 'date' ? 'Tarix: d, dd (gün), m, mm (ay), yy, yyyy, h, hh, mm (dəqiqə), ss. Məs.: d.m.yyyy h:mm'
              : '@ — sahənin dəyəri. Məs.: TEL: @'} Nümunə: <b>${esc(E.formatField(ct.field, sampleValues().v, ct.fmt || undefined))}</b></p>` : ''}
        ${ct.type === 'image' ? `<div class="dz-two"><div><label class="f" for="dzImgFit">Yerləşmə</label><select id="dzImgFit">${opt('contain', 'Tam görünsün', ct.fit)}${opt('cover', 'Xananı doldursun', ct.fit)}</select></div>
          ${ct.src === 'custom' ? `<div><span class="f">Şəkil</span><button type="button" data-dz="img-up">${ct.path ? 'Dəyiş' : 'Şəkil seç'}</button></div>` : ''}</div>` : ''}
      </details>
      <details class="dz-sec" open><summary>Şrift və düzləndirmə</summary>
        <div class="dz-two"><div><label class="f" for="dzFont">Şrift</label><select id="dzFont">${Object.keys(E.FONTS).map((f) => opt(f, f, s.font || 'Calibri')).join('')}</select></div>
          <div class="dz-fs">${numIn('dzFs', s.fs ?? 1.7, 0.1, 'Ölçü', 'min="0.3"')}<div><label class="f" for="dzUnit">&nbsp;</label><select id="dzUnit">${opt('mm', 'mm', s.unit || 'mm')}${opt('pt', 'pt', s.unit || 'mm')}</select></div></div></div>
        <div class="dz-tg">
          <button type="button" class="tg${s.b ? ' on' : ''}" data-tg="b" aria-pressed="${!!s.b}" title="Qalın"><b>B</b></button>
          <button type="button" class="tg${s.i ? ' on' : ''}" data-tg="i" aria-pressed="${!!s.i}" title="Maili"><i>I</i></button>
          <button type="button" class="tg${s.u ? ' on' : ''}" data-tg="u" aria-pressed="${!!s.u}" title="Altından xətt"><u>U</u></button>
          <input type="color" id="dzColor" value="${esc(s.color || '#000000')}" title="Mətn rəngi" aria-label="Mətn rəngi">
          <span class="sp"></span>
          ${['left', 'center', 'right'].map((a) => `<button type="button" class="tg${(s.ha || 'center') === a ? ' on' : ''}" data-ha="${a}" title="${{ left: 'Sola', center: 'Mərkəzə', right: 'Sağa' }[a]}">${{ left: '⇤', center: '↔', right: '⇥' }[a]}</button>`).join('')}
          ${['top', 'middle', 'bottom'].map((a) => `<button type="button" class="tg${(s.va || 'middle') === a ? ' on' : ''}" data-va="${a}" title="${{ top: 'Yuxarı', middle: 'Ortaya', bottom: 'Aşağı' }[a]}">${{ top: '⤒', middle: '↕', bottom: '⤓' }[a]}</button>`).join('')}
        </div>
        <div class="dz-two"><div><label class="f" for="dzRot">Fırlatma</label><select id="dzRot">${opt(0, '0°', s.rot || 0)}${opt(90, '90°', s.rot || 0)}${opt(270, '270°', s.rot || 0)}</select></div>
          ${numIn('dzLh', s.lh ?? 1.05, 0.05, 'Sətir aralığı', 'min="0.6" max="3"')}</div>
        <label class="chk"><input type="checkbox" id="dzWrap"${s.wrap ? ' checked' : ''}> Mətni sətirlərə böl</label>
        <label class="chk"><input type="checkbox" id="dzFit"${s.fit !== false ? ' checked' : ''}> Sığmasa kiçilt</label>
      </details>
      <details class="dz-sec" open><summary>Fon, boşluq, haşiyə</summary>
        <div class="dz-two"><div><label class="f" for="dzFill">Fon</label><select id="dzFill">${opt('none', 'Yoxdur', fillMode)}${opt('hl', 'Vurğu rəngi', fillMode)}${opt('color', 'Rəng seç', fillMode)}</select></div>
          <div><label class="f" for="dzFillC">Rəng</label><input type="color" id="dzFillC" value="${esc(fillMode === 'color' ? s.fill : (fillMode === 'hl' ? t.highlight || '#f8cbad' : '#ffffff'))}"${fillMode === 'color' ? '' : ' disabled'}></div></div>
        <span class="f">Daxili boşluq, mm (yuxarı, sağ, aşağı, sol)</span>
        <div class="dz-four">${[0, 1, 2, 3].map((i) => `<input type="number" step="0.1" min="0" data-pad="${i}" value="${r3(nz(pad[i], 0))}" aria-label="Boşluq ${['yuxarı', 'sağ', 'aşağı', 'sol'][i]}">`).join('')}</div>
        <table class="dz-bd"><thead><tr><th>Haşiyə</th><th></th><th>mm</th><th>Xətt</th><th>Rəng</th></tr></thead><tbody>${['t', 'r', 'b', 'l'].map(bdRow).join('')}</tbody></table>
        <div class="dz-tg"><span class="muted">Seçimə:</span>
          <input type="number" id="bdw" step="0.05" min="0.05" value="0.2" aria-label="Qalınlıq" style="width:70px">
          <select id="bds" aria-label="Xətt">${E.BSTYLES.map((x) => opt(x, x, 'solid')).join('')}</select><input type="color" id="bdc" value="#000000" aria-label="Rəng">
          <button type="button" data-dz="bd-all">Hamısı</button><button type="button" data-dz="bd-outer">Xarici</button><button type="button" data-dz="bd-none">Heç biri</button></div>
      </details>
      <details class="dz-sec"><summary>Şablon və etiket ölçüsü</summary>
        <div><label class="f" for="dzName">Şablonun adı</label><input id="dzName" value="${esc(t.name || '')}"></div>
        <div class="dz-two">${numIn('dzW', g.W, 0.5, 'Etiket eni, mm', `min="20" max="300"${D.sizeOpen ? '' : ' disabled'}`)}${numIn('dzH', g.H, 0.5, 'Etiket hündürlüyü, mm', `min="20" max="300"${D.sizeOpen ? '' : ' disabled'}`)}</div>
        ${D.sizeOpen ? '<p class="muted dz-note">Ölçü kilidi açıqdır. Etiket rulonunuzdan (100×76 mm) fərqli ölçü çapda kəsilə bilər.</p>'
          : '<p class="muted dz-note">Etiketin ölçüsü rulona uyğun kilidlidir (100×76 mm). <button type="button" data-dz="size-unlock">Ölçünü dəyiş…</button></p>'}
        <span class="f">Səhifə kənarı, mm (yuxarı, sağ, aşağı, sol)</span>
        <div class="dz-four">${[0, 1, 2, 3].map((i) => `<input type="number" step="0.1" min="0" data-mar="${i}" value="${m[i]}" aria-label="Kənar ${['yuxarı', 'sağ', 'aşağı', 'sol'][i]}">`).join('')}</div>
        <div class="dz-three">${numIn('dzBw', nz(b[0], 0), 0.05, 'Çərçivə, mm', 'min="0" max="3"')}
          <div><label class="f" for="dzBs">Xətt</label><select id="dzBs">${E.BSTYLES.map((x) => opt(x, x, b[1] || 'solid')).join('')}</select></div>
          <div><label class="f" for="dzBc">Rəng</label><input type="color" id="dzBc" value="${esc(b[2] || '#000000')}"></div></div>
        <div class="dz-two"><div><label class="f" for="dzHl">Vurğu rəngi</label><input type="color" id="dzHl" value="${esc(t.highlight || '#f8cbad')}"${t.highlight ? '' : ' disabled'}></div>
          <label class="chk" style="align-self:end"><input type="checkbox" id="dzHlOn"${t.highlight ? ' checked' : ''}> Vurğulu xanaları rəngli çap et</label></div>
        <p class="muted dz-note">${t.id === L.default ? 'Bu şablon əsasdır (★): şablon seçilməyən bütün seriyalar onu istifadə edir.' : 'Bu şablon əsas deyil.'} Seriyaya ayrıca şablon “Seriyalar” bölməsində seçilir.</p>
      </details>`;
    if (D.open) D.root.querySelectorAll('#dzProps details').forEach((x, i) => { if (D.open[i] != null) x.open = D.open[i]; });
  }

  /* ---------- events ---------- */
  function hit(e) {
    const t = tpl(), g = geom(t), rect = $('#dzCanvas').getBoundingClientRect();
    const x = (e.clientX - rect.left) / D.k - g.x0, y = (e.clientY - rect.top) / D.k - g.y0;
    const find = (edges, v) => { for (let i = 0; i < edges.length - 1; i++) if (v < edges[i + 1]) return i; return edges.length - 2; };
    return { r: find(g.ry, Math.max(0, y)), c: find(g.cx, Math.max(0, x)) };
  }
  function selectTo(p, extend) {
    const a = extend && D.anchor ? D.anchor : p;
    setSel({ r0: a.r, c0: a.c, r1: p.r, c1: p.c }, extend ? null : p);
    drawCanvas(); drawProps(); drawToolbar();
  }
  function tip(e, text) { const tp = $('#dzTip'); tp.textContent = text; tp.classList.remove('hidden'); tp.style.left = e.clientX + 14 + 'px'; tp.style.top = e.clientY + 14 + 'px'; }

  function bind() {
    const root = D.root;
    const cv = $('#dzCanvas');
    cv.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; e.preventDefault();
      const p = hit(e); cv.focus({ preventScroll: true }); selectTo(p, e.shiftKey);
      D.drag = { kind: 'sel' };
    });
    $('#dzCh').addEventListener('mousedown', (e) => onHeader(e, 'col'));
    $('#dzRh').addEventListener('mousedown', (e) => onHeader(e, 'row'));
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', () => { if (D.drag && D.drag.kind === 'resize') { $('#dzTip').classList.add('hidden'); drawProps(); } D.drag = null; });

    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
      const a = b.dataset.dz;
      if (a) {
        const map = { undo, redo, merge, unmerge, 'row-above': () => insert('row', true), 'row-below': () => insert('row', false), 'col-left': () => insert('col', true), 'col-right': () => insert('col', false),
          'row-del': () => remove('row'), 'col-del': () => remove('col'), 'fmt-copy': copyFmt, 'fmt-paste': pasteFmt, 'bd-all': () => borderPreset('all'), 'bd-outer': () => borderPreset('outer'), 'bd-none': () => borderPreset('none'),
          'tpl-new': () => tplAction('new'), 'tpl-dup': () => tplAction('dup'), 'tpl-del': () => tplAction('del'), 'tpl-default': () => tplAction('default'), 'tpl-reset': () => tplAction('reset'), 'img-up': uploadImg,
          'size-unlock': () => { if (confirm('Etiketin ölçüsü printerdəki rulona (100×76 mm) uyğundur. Ölçünü dəyişsəniz etiket çapda kəsilə və ya bir neçə səhifəyə bölünə bilər. Yenə də dəyişmək istəyirsiniz?')) { D.sizeOpen = true; drawProps(); } } };
        if (map[a]) map[a]();
        return;
      }
      if (b.dataset.tg) { const s = E.cellStyle(tpl().base || {}, (primary(tpl()) || {}).style); setStyle('', b.dataset.tg, !s[b.dataset.tg]); drawProps(); }
      else if (b.dataset.ha) { setStyle('', 'ha', b.dataset.ha); drawProps(); }
      else if (b.dataset.va) { setStyle('', 'va', b.dataset.va); drawProps(); }
    });

    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
  }

  function onHeader(e, axis) {
    if (e.button !== 0) return;
    const t = tpl(), g = geom(t);
    const sep = e.target.closest(axis === 'col' ? '[data-colsep]' : '[data-rowsep]');
    if (sep) {
      e.preventDefault();
      const i = +(axis === 'col' ? sep.dataset.colsep : sep.dataset.rowsep);
      D.drag = { kind: 'resize', axis, i, start: axis === 'col' ? g.cols.slice() : g.rows.slice(), x: e.clientX, y: e.clientY, edges: axis === 'col' ? g.cx : g.ry };
      return;
    }
    const h = e.target.closest(axis === 'col' ? '[data-col]' : '[data-row]'); if (!h) return;
    e.preventDefault();
    const i = +(axis === 'col' ? h.dataset.col : h.dataset.row);
    const nR = t.rows.length - 1, nC = t.cols.length - 1;
    if (axis === 'col') {
      const a = e.shiftKey && D.anchor ? D.anchor.c : i;
      setSel({ r0: 0, r1: nR, c0: a, c1: i }, e.shiftKey ? null : { r: 0, c: i });
    } else {
      const a = e.shiftKey && D.anchor ? D.anchor.r : i;
      setSel({ r0: a, r1: i, c0: 0, c1: nC }, e.shiftKey ? null : { r: i, c: 0 });
    }
    D.drag = { kind: 'hsel', axis };
    drawCanvas(); drawProps(); drawToolbar();
  }

  function onMove(e) {
    if (!D.drag || !D.root || !D.root.isConnected) return;
    if (D.drag.kind === 'sel') {
      const p = hit(e), a = D.anchor || p;
      const before = JSON.stringify(D.sel);
      setSel({ r0: a.r, c0: a.c, r1: p.r, c1: p.c });
      if (JSON.stringify(D.sel) !== before) { drawCanvas(); drawProps(); drawToolbar(); }
    } else if (D.drag.kind === 'hsel') {
      const p = hit(e), t = tpl();
      const before = JSON.stringify(D.sel);
      if (D.drag.axis === 'col') setSel({ r0: 0, r1: t.rows.length - 1, c0: D.anchor.c, c1: p.c });
      else setSel({ r0: D.anchor.r, r1: p.r, c0: 0, c1: t.cols.length - 1 });
      if (JSON.stringify(D.sel) !== before) { drawCanvas(); drawProps(); }
    } else if (D.drag.kind === 'resize') {
      const { axis, i, start, edges } = D.drag;
      let pos = edges[i + 1] + ((axis === 'col' ? e.clientX - D.drag.x : e.clientY - D.drag.y) / D.k);
      const step = D.snap ? 0.5 : 0.05;
      pos = Math.round(pos / step) * step;
      const lo = edges[i] + MIN, hi = edges[i + 2] - MIN;
      pos = Math.max(lo, Math.min(hi, pos));
      const a = pos - edges[i], b = start[i] + start[i + 1] - a;
      mutate('resize' + axis + i, (t) => {
        const sizes = start.slice(); sizes[i] = a; sizes[i + 1] = b;
        if (axis === 'col') t.cols = sizes.map(r4); else t.rows = sizes.map(r4);
      }, { props: false });
      tip(e, `${axis === 'col' ? colName(i) : i + 1}: ${a.toFixed(2)} mm  |  ${axis === 'col' ? colName(i + 1) : i + 2}: ${b.toFixed(2)} mm`);
    }
  }

  function onInput(e) {
    const el = e.target, id = el.id, t = tpl();
    if (!D.root.contains(el) || el.closest('#dzBar')) return;
    const v = el.value, n = Number(v);
    const isNum = el.type === 'number';
    if (isNum && (v === '' || !Number.isFinite(n))) return;
    if (id === 'dzColW') setTrack('col', D.sel.c0, n);
    else if (id === 'dzRowH') setTrack('row', D.sel.r0, n);
    else if (id === 'dzText') setContent((c) => ({ type: 'text', text: v }));
    else if (id === 'dzFmt') setContent((c) => { if (v.trim()) c.fmt = v; else delete c.fmt; return c; });
    else if (id === 'dzFs') setStyle('fs', 'fs', Math.max(0.3, n));
    else if (id === 'dzLh') setStyle('lh', 'lh', n);
    else if (id === 'dzColor') setStyle('color', 'color', v);
    else if (id === 'dzFillC') setStyle('fillc', 'fill', v);
    else if (el.dataset.pad != null) {
      const p = Array.isArray(E.cellStyle(t.base || {}, (primary(t) || {}).style).pad) ? E.cellStyle(t.base || {}, (primary(t) || {}).style).pad.slice() : [0, 0, 0, 0];
      mutate('pad' + el.dataset.pad, (tt) => { for (const c of fillSel(tt)) { c.style = c.style || {}; const cp = Array.isArray(c.style.pad) ? c.style.pad.slice() : p.slice(); cp[+el.dataset.pad] = Math.max(0, n); c.style.pad = cp; } }, { props: false });
    } else if (el.dataset.bdw) setBorder(el.dataset.bdw, 0, Math.max(0.05, n));
    else if (el.dataset.bdc) setBorder(el.dataset.bdc, 2, v);
    else if (id === 'dzName') { mutate('name', (tt) => { tt.name = v; }, { props: false }); drawToolbar(); }
    else if (id === 'dzW' || id === 'dzH') { if (D.sizeOpen && n >= 20 && n <= 300) mutate(id, (tt) => { tt[id === 'dzW' ? 'width' : 'height'] = n; }, { props: false }); }
    else if (el.dataset.mar != null) mutate('mar' + el.dataset.mar, (tt) => { const m = (tt.margin || [0, 0, 0, 0]).slice(); m[+el.dataset.mar] = Math.max(0, n); tt.margin = m; }, { props: false });
    else if (id === 'dzBw') mutate('bw', (tt) => { const b = (tt.border || [0, 'solid', '#000000']).slice(); b[0] = Math.max(0, n); tt.border = b; }, { props: false });
    else if (id === 'dzBc') mutate('bc', (tt) => { const b = (tt.border || [0, 'solid', '#000000']).slice(); b[2] = v; tt.border = b; }, { props: false });
    else if (id === 'dzHl') mutate('hl', (tt) => { tt.highlight = v; }, { props: false });
  }

  function onChange(e) {
    const el = e.target, id = el.id, v = el.value;
    if (!D.root.contains(el)) return;
    if (id === 'dzTpl') { D.tplId = v; D.sel = null; setSel({ r0: 0, c0: 0, r1: 0, c1: 0 }); D.lastKey = ''; drawAll(); return; }
    if (id === 'dzSample') { D.sample = v; drawCanvas(); drawProps(); return; }
    if (id === 'dzGrid') { D.grid = el.checked; drawCanvas(); return; }
    if (id === 'dzSnap') { D.snap = el.checked; return; }
    if (id === 'dzType') {
      setContent((c) => {
        if (v === 'empty') return { type: 'empty' };
        if (v === 'text') return { type: 'text', text: c.type === 'text' ? c.text : '' };
        if (v === 'caption') return { type: 'caption', key: c.key || Object.keys(CAPS())[0], lang: c.lang || 0 };
        if (v === 'field') return { type: 'field', field: c.field || 'series' };
        const src = v.split(':')[1];
        return { type: 'image', src, fit: c.fit || 'contain', ...(src === 'custom' && c.path ? { path: c.path } : {}) };
      });
      drawProps(); drawToolbar();
      if (v === 'image:custom' && !(primary(tpl()).content || {}).path) uploadImg();
      return;
    }
    if (id === 'dzCap') { setContent((c) => ({ ...c, key: v })); drawProps(); }
    else if (id === 'dzLang') { setContent((c) => ({ ...c, lang: +v })); drawProps(); }
    else if (id === 'dzField') { setContent((c) => { const o = { type: 'field', field: v }; return o; }); drawProps(); }
    else if (id === 'dzImgFit') setContent((c) => ({ ...c, fit: v }));
    else if (id === 'dzFont') setStyle('', 'font', v);
    else if (id === 'dzUnit') {
      const s = E.cellStyle(tpl().base || {}, (primary(tpl()) || {}).style);
      const fs = nz(s.fs, 1.7), from = s.unit || 'mm';
      if (from !== v) { mutate('', (t) => { for (const c of fillSel(t)) { c.style = c.style || {}; c.style.unit = v; c.style.fs = r3(v === 'pt' ? fs * 72 / 25.4 : fs * 25.4 / 72); } }); }
    } else if (id === 'dzRot') setStyle('', 'rot', +v);
    else if (id === 'dzWrap') setStyle('', 'wrap', el.checked);
    else if (id === 'dzFit') setStyle('', 'fit', el.checked);
    else if (id === 'dzFill') {
      if (v === 'none') setStyle('', 'fill', ''); else if (v === 'hl') setStyle('', 'fill', '@hl'); else setStyle('', 'fill', $('#dzFillC').value === '#ffffff' ? '#ffff00' : $('#dzFillC').value);
      drawProps();
    } else if (el.dataset.bdon) { if (el.checked) setBorder(el.dataset.bdon, 0, 0.2); else setBorder(el.dataset.bdon, 'off'); drawProps(); }
    else if (el.dataset.bds) setBorder(el.dataset.bds, 1, v);
    else if (id === 'dzBs') mutate('', (tt) => { const b = (tt.border || [0, 'solid', '#000000']).slice(); b[1] = v; tt.border = b; }, { props: false });
    else if (id === 'dzHlOn') { mutate('', (tt) => { tt.highlight = el.checked ? ($('#dzHl').value || '#f8cbad') : ''; }); }
    else if (id === 'dzColW' || id === 'dzRowH') {
      // show the size actually used (it may have been limited); keep focus where the user is going next
      const g = geom(tpl()); el.value = r3(id === 'dzColW' ? g.cols[D.sel.c0] : g.rows[D.sel.r0]).toFixed(2);
    }
  }

  async function uploadImg() {
    try {
      const f = await D.ctx.pickFile('image/png,image/jpeg,image/webp'); if (!f) return;
      const blob = await D.ctx.processImage(f, { max: 1200, type: 'image/png' });
      const path = D.ctx.addPending(`images/layout/${tpl().id}-${Date.now().toString(36)}.png`, blob);
      setContent((c) => ({ type: 'image', src: 'custom', fit: c.fit || 'contain', path }));
      drawProps();
    } catch (err) { D.ctx.msg(err.message); }
  }

  function onKey(e) {
    if (!D.root || !D.root.isConnected || !D.root.offsetParent) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = ['input', 'textarea', 'select'].includes(tag);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !typing && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && !typing && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'c' && !typing) { e.preventDefault(); copyFmt(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'v' && !typing) { e.preventDefault(); pasteFmt(); }
    else if (!typing && (e.key === 'Delete' || e.key === 'Backspace') && D.sel) { e.preventDefault(); clearContent(); }
    else if (!typing && e.target.id === 'dzCanvas' && D.sel && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const t = tpl(), d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      const from = e.shiftKey ? { r: D.sel.r1, c: D.sel.c1 } : { r: d[0] > 0 ? D.sel.r1 : D.sel.r0, c: d[1] > 0 ? D.sel.c1 : D.sel.c0 };
      const p = { r: Math.max(0, Math.min(t.rows.length - 1, from.r + d[0])), c: Math.max(0, Math.min(t.cols.length - 1, from.c + d[1])) };
      selectTo(p, e.shiftKey);
    }
  }
  document.addEventListener('keydown', onKey);
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (D.root && D.root.isConnected) drawCanvas(); }, 150); });

  /* Called by admin.js when the data is replaced (discard, import) — old undo steps no longer apply. */
  function reset() { D.undo = []; D.redo = []; D.lastKey = ''; D.sel = null; }

  global.Designer = { mount, reset, _state: D };
})(window);
