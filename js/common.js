/* Shared code: data loading, formatting and label drawing.
   Used by index.html (label printing) and admin.html (admin panel). */
'use strict';
(function (global) {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function loadData() {
    const res = await fetch('data/data.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('data/data.json yüklənmədi (' + res.status + ')');
    return res.json();
  }

  // Only allow images that live inside this site (or blob:/data: previews made in the admin panel).
  function safeSrc(path) {
    if (!path) return '';
    const p = String(path);
    if (p.startsWith('blob:') || p.startsWith('data:image/')) return p;
    if (/^images\/[A-Za-z0-9_\-./]+$/.test(p) && !p.includes('..')) return p;
    return '';
  }

  const pad = (n) => String(n).padStart(2, '0');
  // Excel format d.m.yyyy h:mm
  const fmtDate = (d) => `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} ${d.getHours()}:${pad(d.getMinutes())}`;
  const fmtLen = (n) => (Number.isFinite(n) ? n.toFixed(1) + 'm' : '');
  const fmtTotal = (n) => (Number.isFinite(n) && n ? Math.round(n) + 'm' : '');

  function findByAz(list, az) { return (list || []).find((x) => x.az === az) || { az: az || '', en: '' }; }

  /* Builds the values printed on the label from the operator's choices. */
  function labelValues(data, st) {
    const p = data.profiles.find((x) => x.id === st.profileId) || {};
    const s = data.series.find((x) => x.id === (p.series || st.seriesId)) || {};
    const rub = data.rubbers.find((x) => x.id === p.rubber) || { az: '', en: '' };
    const body = findByAz(data.bodyColors, st.body);
    const lo = findByAz(data.laminations, st.lamOut);
    const li = findByAz(data.laminations, st.lamIn);
    const len = Number(st.length);
    const total = len * Number(st.pieces);
    const kg = Number(p.kgPerM);
    const weight = p.kgPerM != null && p.kgPerM !== '' && Number.isFinite(kg) && kg > 0 && total > 0
      ? Math.round(kg * total) + ' ' + (data.label?.weightUnit || 'kq') : '';
    return {
      series: s.name || '', profileAz: p.az || '', profileEn: p.en || '', code: p.code || '',
      rubberAz: rub.az, rubberEn: rub.en, bodyAz: body.az, bodyEn: body.en,
      lamOutAz: lo.az, lamOutEn: lo.en, lamInAz: li.az, lamInEn: li.en,
      length: fmtLen(len), total: fmtTotal(total), weight,
      date: fmtDate(st.date || new Date()), shift: st.shift || '', image: p.image || '',
    };
  }

  /* Label grid: 7 columns (Excel B..H) x 14 rows, then the footer.
     [row, col, rowSpan, colSpan, text, classes, font size in mm] */
  function labelHTML(data, v, imgSrc, resolve) {
    const R = resolve || safeSrc;
    const C = data.captions || {};
    const c = (k, i) => (C[k] || ['', ''])[i];
    const co = data.company || {};
    const cells = [
      [1, 1, 1, 1, c('series', 0), 'cap', 1.7], [2, 1, 1, 1, c('series', 1), 'cap', 1.7],
      [1, 2, 2, 2, v.series, 'val hl', 3.6],
      [1, 4, 1, 2, c('profile', 0), 'cap', 1.7], [2, 4, 1, 2, c('profile', 1), 'cap', 1.7],
      [1, 6, 1, 2, v.profileAz, 'val hl', 1.9], [2, 6, 1, 2, v.profileEn, 'val', 1.6],
      [3, 1, 1, 1, c('code', 0), 'cap', 1.7], [4, 1, 1, 1, c('code', 1), 'cap', 1.7],
      [3, 2, 2, 2, v.code, 'val', 2.4],
      [3, 4, 1, 2, c('rubber', 0), 'cap', 1.35], [4, 4, 1, 2, c('rubber', 1), 'cap', 1.35],
      [3, 6, 1, 2, v.rubberAz, 'val', 1.8], [4, 6, 1, 2, v.rubberEn, 'val', 1.8],
      [5, 1, 1, 1, c('body', 0), 'cap', 1.7], [6, 1, 1, 1, c('body', 1), 'cap', 1.7],
      [5, 2, 2, 3, v.bodyAz, 'val', 2.8], [5, 5, 2, 3, v.bodyEn, 'val', 2.8],
      [7, 1, 2, 1, c('lamination', 0), 'cap', 1.7], [7, 2, 2, 1, c('outside', 0), 'cap', 1.9],
      [7, 3, 2, 2, v.lamOutAz, 'val hl', 2.1], [7, 5, 2, 1, c('inside', 0), 'cap', 1.9],
      [7, 6, 2, 2, v.lamInAz, 'val hl', 2.1],
      [9, 1, 2, 1, c('lamination', 1), 'cap', 1.7], [9, 2, 2, 1, c('outside', 1), 'cap', 1.7],
      [9, 3, 2, 2, v.lamOutEn, 'val', 2.1], [9, 5, 2, 1, c('inside', 1), 'cap', 1.7],
      [9, 6, 2, 2, v.lamInEn, 'val', 2.1],
      [11, 1, 1, 1, c('length', 0), 'cap', 1.7], [12, 1, 1, 1, c('length', 1), 'cap', 1.7],
      [11, 2, 2, 1, v.length, 'val hl', 2.8],
      [11, 3, 1, 2, c('total', 0), 'cap', 1.7], [12, 3, 1, 2, c('total', 1), 'cap', 1.7],
      [11, 5, 2, 1, v.total, 'val hl', 2.8],
      [11, 6, 1, 1, c('weight', 0), 'cap', 1.2], [12, 6, 1, 1, c('weight', 1), 'cap', 1.2],
      [11, 7, 2, 1, v.weight, 'val', 2.8],
      [13, 1, 1, 1, c('date', 0), 'cap', 1.6], [14, 1, 1, 1, c('date', 1), 'cap', 1.6],
      [13, 2, 2, 3, v.date, 'val', 3.6],
      [13, 5, 1, 2, c('shift', 0), 'cap', 2.4], [14, 5, 1, 2, c('shift', 1), 'cap', 2.4],
      [13, 7, 2, 1, v.shift, 'val hl', 2.6],
    ];
    const grid = cells.map(([r, col, rs, cs, t, cls, fs]) =>
      `<div class="lc ${cls}" style="grid-area:${r}/${col}/span ${rs}/span ${cs}"><span class="fit" data-fs="${fs}">${esc(t)}</span></div>`).join('');
    const img = imgSrc ? `<img src="${esc(imgSrc)}" alt="">` : '';
    const logo = R(co.logo), qr = R(co.qr);
    const hl = data.label?.highlight === false ? 'transparent' : (/^#[0-9a-fA-F]{3,8}$/.test(data.label?.highlightColor || '') ? data.label.highlightColor : '#f8cbad');
    return `<div class="label" style="--hl:${hl};width:${+data.label?.width || 100}mm;height:${+data.label?.height || 76}mm">
      <div class="lgrid">${grid}</div>
      <div class="lfoot">
        <div class="fimg">${img}</div>
        <div class="flogo">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<span class="fit" data-fs="1.9">${esc(co.madeIn)}</span></div>
        <div class="fqr">${qr ? `<img src="${esc(qr)}" alt="">` : ''}<div class="fcontact"><span class="fit" data-fs="1.5">TEL: ${esc(co.phone)}</span><span class="fit" data-fs="1.6"><b>${esc(co.website)}</b></span></div></div>
      </div></div>`;
  }

  /* Shrink text until it fits its cell (like Excel's "shrink to fit"). */
  function fitAll(root) {
    root.querySelectorAll('.fit').forEach((el) => {
      let fs = parseFloat(el.dataset.fs) || 2;
      const box = el.parentElement;
      el.style.fontSize = fs + 'mm';
      let guard = 40;
      while (guard-- > 0 && fs > 0.7 && (el.scrollWidth > box.clientWidth - 2 || el.offsetHeight > box.clientHeight)) {
        fs *= 0.92; el.style.fontSize = fs.toFixed(3) + 'mm';
      }
    });
  }

  global.Etiket = { esc, loadData, safeSrc, labelValues, labelHTML, fitAll, fmtDate };
})(window);
