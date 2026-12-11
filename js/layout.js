/* Data-driven label layout: templates (grid of rows/columns in mm, merged cells, styles),
   the default template that reproduces the original label, migration, formats and rendering.
   Loaded after common.js on both pages; extends window.Etiket. */
'use strict';
(function (global) {
  const E = global.Etiket;
  const esc = E.esc;
  const MM = 96 / 25.4; // CSS px per mm

  /* ---------- fields that a cell can show ---------- */
  // key: [Azerbaijani name, kind, default format]
  const FIELDS = {
    series: ['Seriya adı', 'text'], profileAz: ['Profil (AZ)', 'text'], profileEn: ['Profil (EN)', 'text'], code: ['Kod', 'text'],
    rubberAz: ['Rezin (AZ)', 'text'], rubberEn: ['Rezin (EN)', 'text'], bodyAz: ['Gövdə rəngi (AZ)', 'text'], bodyEn: ['Gövdə rəngi (EN)', 'text'],
    lamOutAz: ['Üzləmə çöl (AZ)', 'text'], lamOutEn: ['Üzləmə çöl (EN)', 'text'], lamInAz: ['Üzləmə iç (AZ)', 'text'], lamInEn: ['Üzləmə iç (EN)', 'text'],
    length: ['Uzunluq', 'number', '0.0"m"'], pieces: ['Bağlamada ədəd', 'number', '0'], total: ['Ümumi uzunluq', 'number', '0"m"'],
    kgPerM: ['Çəki, kq/m', 'number', '0.000'], weight: ['Brüt çəki', 'number', '0 "kq"'], date: ['Tarix və saat', 'date', 'd.m.yyyy h:mm'],
    shift: ['Növbə', 'text'], phone: ['Telefon', 'text'], website: ['Sayt', 'text'], madeIn: ['Loqo altı yazı (Made in…)', 'text'],
  };
  const FONTS = {
    Calibri: "Calibri,Carlito,'Segoe UI',Arial,sans-serif", Arial: 'Arial,Helvetica,sans-serif', 'Arial Narrow': "'Arial Narrow',Arial,sans-serif",
    'Segoe UI': "'Segoe UI',Arial,sans-serif", Tahoma: 'Tahoma,Verdana,sans-serif', Verdana: 'Verdana,sans-serif',
    'Times New Roman': "'Times New Roman',Times,serif", Georgia: 'Georgia,serif', 'Courier New': "'Courier New',Courier,monospace", Impact: "Impact,'Arial Black',sans-serif",
  };
  const BSTYLES = ['solid', 'dashed', 'dotted', 'double'];

  /* ---------- sanitising (style values end up in inline CSS) ---------- */
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const color = (v, d = '') => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : d);
  const r4 = (n) => Math.round(n * 1e4) / 1e4;

  /* ---------- formats (Excel-like subset) ---------- */
  function tokens(fmt, re) {
    const out = []; let i = 0, lit = '';
    const push = () => { if (lit) { out.push({ lit }); lit = ''; } };
    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === '"') { const j = fmt.indexOf('"', i + 1); lit += j < 0 ? fmt.slice(i + 1) : fmt.slice(i + 1, j); i = j < 0 ? fmt.length : j + 1; continue; }
      if (ch === '\\' && i + 1 < fmt.length) { lit += fmt[i + 1]; i += 2; continue; }
      re.lastIndex = i; const m = re.exec(fmt);
      if (m && m.index === i && m[0]) { push(); out.push({ tok: m[0] }); i += m[0].length; continue; }
      lit += ch; i++;
    }
    push(); return out;
  }
  function fmtNumber(v, fmt) {
    if (v == null || v === '' || !Number.isFinite(Number(v))) return '';
    v = Number(v);
    if (!fmt) return String(v);
    let used = false;
    return tokens(fmt, /[0#][0#,]*(?:\.[0#]+)?|\.[0#]+/y).map((t) => {
      if (t.lit != null) return t.lit;
      if (used) return t.tok; used = true;
      const dec = (t.tok.split('.')[1] || '').length, k = 10 ** dec;
      const r = Math.round(Math.abs(v) * k + 1e-9) / k;
      let [ip, fp] = r.toFixed(dec).split('.');
      if (t.tok.includes(',')) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (v < 0 && r ? '-' : '') + ip + (fp ? '.' + fp : '');
    }).join('');
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  function fmtDateStr(d, fmt) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    const ts = tokens(fmt || 'd.m.yyyy h:mm', /d+|m+|y+|h+|s+/y);
    const kinds = ts.map((t) => t.tok && t.tok[0]);
    return ts.map((t, i) => {
      if (t.lit != null) return t.lit;
      const s = t.tok, n = s.length;
      if (s[0] === 'm') {
        const prev = kinds.slice(0, i).filter(Boolean).pop(), next = kinds.slice(i + 1).find(Boolean);
        if (n <= 2 && (prev === 'h' || next === 's')) return n === 2 ? pad2(d.getMinutes()) : String(d.getMinutes());
        return n === 2 ? pad2(d.getMonth() + 1) : String(d.getMonth() + 1);
      }
      if (s[0] === 'd') return n >= 2 ? pad2(d.getDate()) : String(d.getDate());
      if (s[0] === 'y') return n <= 2 ? pad2(d.getFullYear() % 100) : String(d.getFullYear());
      if (s[0] === 'h') return n >= 2 ? pad2(d.getHours()) : String(d.getHours());
      return n >= 2 ? pad2(d.getSeconds()) : String(d.getSeconds());
    }).join('');
  }
  function fmtText(v, fmt) {
    v = v == null ? '' : String(v);
    if (!fmt || !fmt.includes('@')) return v;
    return tokens(fmt, /@/y).map((t) => (t.lit != null ? t.lit : v)).join('');
  }
  function formatField(field, v, fmt) {
    const f = FIELDS[field]; if (!f) return '';
    const raw = (v.raw || {})[field];
    if (f[1] === 'number') return fmtNumber(raw, fmt ?? f[2]);
    if (f[1] === 'date') return fmtDateStr(raw, fmt ?? f[2]);
    return fmtText(v[field], fmt);
  }

  /* ---------- default template = the original hard-coded label ---------- */
  const BD = [0.2, 'solid', '#000000'];
  function defaultTemplate(data) {
    const L = data.label || {};
    const W = num(L.width, 20, 300, 100), H = num(L.height, 20, 300, 76), bw = 0.25;
    const iw = W - 2 * bw, ih = H - 2 * bw;
    const hl = L.highlight === false ? '' : color(L.highlightColor, '#f8cbad');
    const unit = String(L.weightUnit ?? 'kq').replace(/["\\]/g, '');
    // Upper grid: 7 columns (29fr + 6x11.83fr) x 14 rows in 71.5 % of the height.
    // Footer: 3 parts (43/23.66/35.49fr) with 0.8 x 1 mm padding. Column edges of both are merged into one grid.
    const c0 = iw * 29 / 99.98, cu = iw * 11.83 / 99.98, fw = iw - 2, f1 = fw * 43 / 102.15, f2 = fw * 23.66 / 102.15;
    const xF1 = 1 + f1, xF2 = xF1 + f2;
    const cols = [c0, cu, xF1 - (c0 + cu), c0 + 2 * cu - xF1, cu, cu, cu, iw - (c0 + 5 * cu)];
    const topH = ih * 0.715, rowH = topH / 14, footH = ih - topH, fin = footH - 1.6;
    const ftLine = 1.5 * 1.1, webLine = 1.6 * 1.1, madeLine = 1.9 * 1.5;
    const qrRow = fin - (ftLine + webLine) - 0.4;              // QR picture row inside the footer
    const r0 = 0.8 + qrRow + 0.4;                              // footer row 1: pictures
    const rows = [...Array(14).fill(rowH), r0, ftLine, footH - r0 - ftLine];
    const x = (i) => cols.slice(0, i).reduce((a, b) => a + b, 0);
    const y = (i) => rows.slice(0, i).reduce((a, b) => a + b, 0) - topH; // y inside footer
    // logo: 13 mm high, centred in the logo column's picture area
    const logoArea = fin - madeLine - 0.4, logoTop = 0.8 + (logoArea - 13) / 2;
    const logoC = (xF1 + xF2) / 2, logoCell = [x(3), x(5)];
    const qrC = (xF2 + iw - 1) / 2, qrCell = [x(5), iw];
    const madeC = 0.8 + logoArea + 0.4 + madeLine / 2, madeCell = [y(15), footH];
    const noBd = { t: 0, r: 0, b: 0, l: 0 };

    const S = { 1: 0, 2: 1, 3: 2, 4: 4, 5: 5, 6: 6, 7: 7 }, Ee = { 2: 1, 3: 2, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8 };
    const cap = (k, l) => ({ type: 'caption', key: k, lang: l }), fld = (f) => ({ type: 'field', field: f });
    // [row, col, rowSpan, colSpan, content, highlighted, font size mm] (1-based rows/cols of the old 7-column grid)
    const old = [
      [1, 1, 1, 1, cap('series', 0), 0, 1.7], [2, 1, 1, 1, cap('series', 1), 0, 1.7], [1, 2, 2, 2, fld('series'), 1, 3.6],
      [1, 4, 1, 2, cap('profile', 0), 0, 1.7], [2, 4, 1, 2, cap('profile', 1), 0, 1.7],
      [1, 6, 1, 2, fld('profileAz'), 1, 1.9], [2, 6, 1, 2, fld('profileEn'), 0, 1.6],
      [3, 1, 1, 1, cap('code', 0), 0, 1.7], [4, 1, 1, 1, cap('code', 1), 0, 1.7], [3, 2, 2, 2, fld('code'), 0, 2.4],
      [3, 4, 1, 2, cap('rubber', 0), 0, 1.35], [4, 4, 1, 2, cap('rubber', 1), 0, 1.35],
      [3, 6, 1, 2, fld('rubberAz'), 0, 1.8], [4, 6, 1, 2, fld('rubberEn'), 0, 1.8],
      [5, 1, 1, 1, cap('body', 0), 0, 1.7], [6, 1, 1, 1, cap('body', 1), 0, 1.7],
      [5, 2, 2, 3, fld('bodyAz'), 0, 2.8], [5, 5, 2, 3, fld('bodyEn'), 0, 2.8],
      [7, 1, 2, 1, cap('lamination', 0), 0, 1.7], [7, 2, 2, 1, cap('outside', 0), 0, 1.9], [7, 3, 2, 2, fld('lamOutAz'), 1, 2.1],
      [7, 5, 2, 1, cap('inside', 0), 0, 1.9], [7, 6, 2, 2, fld('lamInAz'), 1, 2.1],
      [9, 1, 2, 1, cap('lamination', 1), 0, 1.7], [9, 2, 2, 1, cap('outside', 1), 0, 1.7], [9, 3, 2, 2, fld('lamOutEn'), 0, 2.1],
      [9, 5, 2, 1, cap('inside', 1), 0, 1.7], [9, 6, 2, 2, fld('lamInEn'), 0, 2.1],
      [11, 1, 1, 1, cap('length', 0), 0, 1.7], [12, 1, 1, 1, cap('length', 1), 0, 1.7], [11, 2, 2, 1, fld('length'), 1, 2.8],
      [11, 3, 1, 2, cap('total', 0), 0, 1.7], [12, 3, 1, 2, cap('total', 1), 0, 1.7], [11, 5, 2, 1, fld('total'), 1, 2.8],
      [11, 6, 1, 1, cap('weight', 0), 0, 1.2], [12, 6, 1, 1, cap('weight', 1), 0, 1.2],
      [11, 7, 2, 1, { type: 'field', field: 'weight', fmt: `0 "${unit}"` }, 0, 2.8],
      [13, 1, 1, 1, cap('date', 0), 0, 1.6], [14, 1, 1, 1, cap('date', 1), 0, 1.6], [13, 2, 2, 3, fld('date'), 0, 3.6],
      [13, 5, 1, 2, cap('shift', 0), 0, 2.4], [14, 5, 1, 2, cap('shift', 1), 0, 2.4], [13, 7, 2, 1, fld('shift'), 1, 2.6],
    ];
    const cells = old.map(([r, c, rs, cs, content, h, fs]) => {
      const cell = { r: r - 1, c: S[c], content, style: { fs } };
      if (rs > 1) cell.rs = rs; if (Ee[c + cs] - S[c] > 1) cell.cs = Ee[c + cs] - S[c];
      if (h) cell.style.fill = '@hl';
      return cell;
    });
    const pad = (t, r, b, l) => [r4(t), r4(r), r4(b), r4(l)];
    cells.push(
      { r: 14, c: 0, rs: 3, cs: 3, content: { type: 'image', src: 'profile', fit: 'contain' }, style: { bd: noBd, pad: pad(0.8, 0, 0.8, 1) } },
      { r: 14, c: 3, cs: 2, content: { type: 'image', src: 'logo', fit: 'contain' },
        style: { bd: noBd, pad: pad(logoTop, 0, r0 - logoTop - 13, Math.max(0, 2 * logoC - logoCell[0] - logoCell[1])) } },
      { r: 15, c: 3, rs: 2, cs: 2, content: fld('madeIn'),
        style: { bd: noBd, fs: 1.9, lh: 1.5, pad: pad(0, 0, Math.max(0, 2 * ((madeCell[0] + madeCell[1]) / 2 - madeC)), Math.max(0, 2 * logoC - logoCell[0] - logoCell[1])) } },
      { r: 14, c: 5, cs: 3, content: { type: 'image', src: 'qr', fit: 'contain' },
        style: { bd: noBd, va: 'top', pad: pad(0.8, Math.max(0, qrCell[0] + qrCell[1] - 2 * qrC), r0 - 0.8 - 13.5, 0) } },
      { r: 15, c: 5, cs: 3, content: { type: 'field', field: 'phone', fmt: 'TEL: @' },
        style: { bd: noBd, fs: 1.5, lh: 1.1, b: false, pad: pad(0, Math.max(0, qrCell[0] + qrCell[1] - 2 * qrC), 0, 0) } },
      { r: 16, c: 5, cs: 3, content: fld('website'),
        style: { bd: noBd, fs: 1.6, lh: 1.1, pad: pad(0, Math.max(0, qrCell[0] + qrCell[1] - 2 * qrC), 0.8, 0) } },
    );
    return {
      id: 't1', name: 'Standart ' + W + '×' + H, width: W, height: H, margin: [0, 0, 0, 0], border: [bw, 'solid', '#000000'],
      highlight: hl, cols: cols.map(r4), rows: rows.map(r4),
      base: { font: 'Calibri', fs: 1.7, unit: 'mm', b: true, i: false, u: false, color: '#000000', ha: 'center', va: 'middle',
        wrap: false, fit: true, rot: 0, lh: 1.05, pad: [0, 0, 0, 0], fill: '', bd: { t: 0, r: BD.slice(), b: BD.slice(), l: 0 } },
      cells,
    };
  }

  /* Adds a layout to data that has none (sites made before the designer existed). */
  function ensureLayout(data) {
    if (!data || typeof data !== 'object') return data;
    // Body colours get a stable id: per-colour weights (profile.kgByColor) are keyed by it,
    // so renaming a colour keeps its weights. Old data gets c1, c2, ... in list order.
    if (Array.isArray(data.bodyColors)) {
      const used = new Set(data.bodyColors.map((b) => b && b.id).filter(Boolean));
      let n = 1;
      for (const b of data.bodyColors) if (b && typeof b === 'object' && !b.id) { while (used.has('c' + n)) n++; b.id = 'c' + n; used.add(b.id); }
    }
    const L = data.layout;
    if (!L || !Array.isArray(L.templates) || !L.templates.length) {
      data.layout = { default: 't1', templates: [defaultTemplate(data)] };
      delete data.label;
    } else if (!L.templates.some((t) => t.id === L.default)) L.default = L.templates[0].id;
    return data;
  }
  function pickTemplate(data, seriesId) {
    const L = (data && data.layout) || {}, ts = L.templates || [];
    const s = (data.series || []).find((x) => x.id === seriesId);
    return ts.find((t) => s && s.layout && t.id === s.layout) || ts.find((t) => t.id === L.default) || ts[0];
  }

  /* Format a field the way the template prints it (first cell showing that field). */
  function fieldText(tpl, field, v) {
    const cell = ((tpl && tpl.cells) || []).find((c) => c.content && c.content.type === 'field' && c.content.field === field);
    return formatField(field, v, cell ? cell.content.fmt : undefined);
  }

  /* ---------- rendering ---------- */
  function cellStyle(base, st) {
    const s = { ...base, ...(st || {}) };
    s.bd = { ...(base.bd || {}), ...((st && st.bd) || {}) };
    return s;
  }
  const side = (b) => (Array.isArray(b) && num(b[0], 0, 3, 0) > 0
    ? `${num(b[0], 0, 3, 0)}mm ${BSTYLES.includes(b[1]) ? b[1] : 'solid'} ${color(b[2], '#000000')}` : 'none');
  const padArr = (p) => (Array.isArray(p) ? [0, 1, 2, 3].map((i) => num(p[i], 0, 50, 0)) : [0, 0, 0, 0]);
  const fsMm = (s) => num(s.fs, 0.3, 60, 1.7) * (s.unit === 'pt' ? 25.4 / 72 : 1);

  function cellText(cell, v, data) {
    const c = cell.content || {};
    if (c.type === 'text') return String(c.text ?? '');
    if (c.type === 'caption') return ((data.captions || {})[c.key] || [])[c.lang ? 1 : 0] ?? '';
    if (c.type === 'field') return formatField(c.field, v, c.fmt);
    return '';
  }

  /* Returns the label HTML. v = labelValues(), imgSrc = profile picture URL, resolve = path -> URL. */
  function labelHTML(data, v, imgSrc, resolve, tpl) {
    const R = resolve || E.safeSrc;
    tpl = tpl || pickTemplate(data, v.seriesId);
    if (!tpl) return '<div class="label"></div>';
    const co = data.company || {};
    const W = num(tpl.width, 10, 400, 100), H = num(tpl.height, 10, 400, 76);
    const m = padArr(tpl.margin), base = tpl.base || {};
    const hl = color(tpl.highlight, '');
    const tr = (a) => (a || []).map((n) => `minmax(0,${num(n, 0.001, 1000, 1)}fr)`).join(' ');
    const cells = (tpl.cells || []).map((cell) => {
      const s = cellStyle(base, cell.style), c = cell.content || {};
      const p = padArr(s.pad);
      const fill = s.fill === '@hl' ? hl : color(s.fill, '');
      const ha = { left: 'flex-start', right: 'flex-end' }[s.ha] || 'center';
      const va = { top: 'flex-start', bottom: 'flex-end' }[s.va] || 'center';
      const st = [
        `grid-area:${num(cell.r, 0, 999, 0) + 1}/${num(cell.c, 0, 999, 0) + 1}/span ${num(cell.rs, 1, 999, 1)}/span ${num(cell.cs, 1, 999, 1)}`,
        `padding:${p.map((n) => n + 'mm').join(' ')}`, `justify-content:${ha}`, `align-items:${va}`,
        `border-top:${side(s.bd.t)}`, `border-right:${side(s.bd.r)}`, `border-bottom:${side(s.bd.b)}`, `border-left:${side(s.bd.l)}`,
      ];
      if (fill) st.push(`background:${fill}`);
      const data_ = `data-ph="${r4(p[1] + p[3])}" data-pv="${r4(p[0] + p[2])}"`;
      if (c.type === 'image') {
        const src = c.src === 'profile' ? imgSrc : c.src === 'logo' ? R(co.logo) : c.src === 'qr' ? R(co.qr) : c.src === 'custom' ? R(c.path) : '';
        const pos = `${{ left: 'left', right: 'right' }[s.ha] || 'center'} ${{ top: 'top', bottom: 'bottom' }[s.va] || 'center'}`;
        const img = src ? `<img src="${esc(src)}" alt="" style="object-fit:${c.fit === 'cover' ? 'cover' : 'contain'};object-position:${pos}${c.src === 'qr' ? ';image-rendering:pixelated' : ''}">` : '';
        return `<div class="lc li" style="${st.join(';')}" ${data_}>${img}</div>`;
      }
      const rot = num(s.rot, 0, 270, 0);
      const ts = [
        `font-family:${FONTS[s.font] || FONTS.Calibri}`, `font-weight:${s.b ? 700 : 400}`, `font-style:${s.i ? 'italic' : 'normal'}`,
        `text-decoration:${s.u ? 'underline' : 'none'}`, `color:${color(s.color, '#000000')}`, `line-height:${num(s.lh, 0.6, 3, 1.05)}`,
        `white-space:${s.wrap && !rot ? 'normal' : 'nowrap'}`, `text-align:${['left', 'right'].includes(s.ha) ? s.ha : 'center'}`,
      ];
      if (rot === 90 || rot === 270) ts.push('writing-mode:vertical-rl'); if (rot === 270) ts.push('transform:rotate(180deg)');
      const fs = r4(fsMm(s));
      return `<div class="lc" style="${st.join(';')}" ${data_}><span class="fit" data-fs="${fs}"${s.fit === false ? ' data-nofit="1"' : ''} style="${ts.join(';')};font-size:${fs}mm">${esc(cellText(cell, v, data))}</span></div>`;
    }).join('');
    const b = Array.isArray(tpl.border) ? tpl.border : [0];
    return `<div class="label" style="width:${W}mm;height:${H}mm;padding:${m.map((n) => n + 'mm').join(' ')}">`
      + `<div class="lbox" style="border:${side(b)};grid-template-columns:${tr(tpl.cols)};grid-template-rows:${tr(tpl.rows)}">${cells}</div></div>`;
  }

  /* Shrink text until it fits its cell (Excel "shrink to fit"). */
  function fitAll(root) {
    root.querySelectorAll('.fit').forEach((el) => {
      let fs = parseFloat(el.dataset.fs) || 2;
      el.style.fontSize = fs + 'mm';
      if (el.dataset.nofit) return;
      const box = el.parentElement;
      const aw = box.clientWidth - (parseFloat(box.dataset.ph) || 0) * MM - 2;
      const ah = box.clientHeight - (parseFloat(box.dataset.pv) || 0) * MM;
      let guard = 40;
      while (guard-- > 0 && fs > 0.7 && (Math.max(el.scrollWidth, el.offsetWidth) > aw || Math.max(el.offsetHeight, el.scrollHeight) > ah + 1)) {
        fs *= 0.92; el.style.fontSize = fs.toFixed(3) + 'mm';
      }
    });
  }

  Object.assign(E, { FIELDS, FONTS, BSTYLES, formatField, fmtNumber, fmtDateStr, fmtText, defaultTemplate, ensureLayout, pickTemplate, fieldText, labelHTML, fitAll, cellStyle });
})(window);
