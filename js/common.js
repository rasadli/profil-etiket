/* Shared code: data loading, formatting and label drawing.
   Used by index.html (label printing) and admin.html (admin panel). */
'use strict';
(function (global) {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function loadData() {
    const res = await fetch('data/data.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('data/data.json yüklənmədi (' + res.status + ')');
    return global.Etiket.ensureLayout(await res.json());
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

  /* kg/m of a profile in a body colour: the colour's own value if set, else the standard one. */
  function kgPerM(p, colorId) {
    const c = p && p.kgByColor && colorId != null ? p.kgByColor[colorId] : null;
    return c != null && c !== '' ? c : p ? p.kgPerM : null;
  }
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
    const kgSrc = kgPerM(p, body.id);
    const kg = Number(kgSrc);
    const hasKg = kgSrc != null && kgSrc !== '' && Number.isFinite(kg) && kg > 0;
    const wRaw = hasKg && total > 0 ? kg * total : null;
    const date = st.date || new Date();
    const co = data.company || {};
    return {
      seriesId: s.id || st.seriesId || '',
      series: s.name || '', profileAz: p.az || '', profileEn: p.en || '', code: p.code || '',
      rubberAz: rub.az, rubberEn: rub.en, bodyAz: body.az, bodyEn: body.en,
      lamOutAz: lo.az, lamOutEn: lo.en, lamInAz: li.az, lamInEn: li.en,
      length: fmtLen(len), total: fmtTotal(total), weight: wRaw != null ? Math.round(wRaw) + ' kq' : '',
      date: fmtDate(date), shift: st.shift || '', image: p.image || '',
      phone: co.phone || '', website: co.website || '', madeIn: co.madeIn || '',
      // raw values: number/date cells format these with their own format
      raw: {
        length: Number.isFinite(len) ? len : null, pieces: Number.isFinite(Number(st.pieces)) ? Number(st.pieces) : null,
        total: Number.isFinite(total) && total ? total : null, kgPerM: hasKg ? kg : null, weight: wRaw, date,
      },
    };
  }

  global.Etiket = { esc, loadData, safeSrc, labelValues, fmtDate, kgPerM }; // layout.js adds labelHTML, fitAll, …
})(window);
