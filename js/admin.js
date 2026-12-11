'use strict';
{
  const E = window.Etiket, esc = E.esc;
  const $ = (id) => document.getElementById(id);
  const CRED = 'etiket.gh.v1';
  const S = { data: null, origStr: '', origImages: new Set(), gh: null, head: '', dataSha: '', pending: new Map(), tab: 'profiles', filter: '', q: '' };

  const CAPTIONS = {
    series: 'Seriya adı', profile: 'Profil', code: 'Kod', rubber: 'Rezin növü', body: 'Gövdə rəngi', lamination: 'Üzləmə rəngi',
    outside: 'Çöl', inside: 'İç', length: 'Uzunluq', total: 'Ümumi uzunluq', weight: 'Brüt çəki', date: 'Qablaşdırılma tarixi', shift: 'Növbə',
  };
  const LISTS = {
    bodyColors: { title: 'Gövdə rəngləri', note: 'Etiketdə “Gövdə rəngi / Body colour” xanasına yazılır. Hər rəng üçün profil çəkisi “Rəngə görə çəki” bölməsində yazılır; adı dəyişəndə çəkilər qalır.' },
    laminations: { title: 'Üzləmə rəngləri', note: 'Çöl və iç üzləmə üçün eyni siyahı istifadə olunur.' },
    rubbers: { title: 'Rezin növləri', note: 'Hər profil üçün rezin növü profil kartında seçilir. İstifadə olunan növ silinə bilməz.' },
  };

  /* ---------- helpers ---------- */
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const imgSrc = (path) => (S.pending.get(path) || {}).url || E.safeSrc(path);
  const dirty = () => S.data && JSON.stringify(S.data) !== S.origStr;
  function msg(el, text, kind) { el.textContent = text; el.className = 'msg ' + (kind || 'err'); el.classList.toggle('hidden', !text); }
  const appMsg = (t, k) => msg($('appMsg'), t, k);
  function refImages(d) {
    const s = new Set(d.profiles.map((p) => p.image).filter(Boolean));
    if (d.company?.logo) s.add(d.company.logo); if (d.company?.qr) s.add(d.company.qr);
    for (const t of d.layout?.templates || []) for (const c of t.cells || []) if (c.content?.type === 'image' && c.content.src === 'custom' && c.content.path) s.add(c.content.path);
    return s;
  }
  function setLoaded(d) {
    E.ensureLayout(d); // older data.json without a layout gets the default template (not counted as a change)
    S.data = d; S.origStr = JSON.stringify(d); S.origImages = refImages(d);
  }
  function getPath(o, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
  function setPath(o, path, val) {
    const ks = path.split('.'); let cur = o;
    for (let i = 0; i < ks.length - 1; i++) { if (cur[ks[i]] == null) cur[ks[i]] = {}; cur = cur[ks[i]]; }
    cur[ks[ks.length - 1]] = val;
  }

  /* '' -> null; '1,38' -> 1.38; anything else that is not a number >= 0 -> NaN */
  function parseKg(t) {
    const s = String(t ?? '').replace(',', '.').trim();
    if (s === '') return null;
    return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : NaN;
  }
  const kgStr = (k) => (k == null || k === '' ? '' : String(k).replace('.', ','));
  const colorKgCount = (p) => Object.values(p.kgByColor || {}).filter((x) => x != null && x !== '').length;

  function validate(d) {
    if (!d || typeof d !== 'object') return 'Fayl düzgün deyil.';
    for (const k of ['series', 'profiles', 'bodyColors', 'laminations', 'rubbers', 'shifts']) if (!Array.isArray(d[k])) return `“${k}” siyahısı yoxdur.`;
    if (!d.company || !d.captions) return 'Şirkət və ya etiket mətnləri bölməsi yoxdur.';
    const sids = new Set(d.series.map((s) => s.id)), rids = new Set(d.rubbers.map((r) => r.id));
    for (const p of d.profiles) {
      if (!p.id || !String(p.az || '').trim()) return 'Adı boş olan profil var.';
      if (!sids.has(p.series)) return `“${p.az}” profilinin seriyası tapılmadı.`;
      if (!rids.has(p.rubber)) return `“${p.az}” profilinin rezin növü tapılmadı.`;
      if (p.kgPerM != null && !(Number(p.kgPerM) >= 0)) return `“${p.az}” profilinin çəkisi yanlışdır.`;
      if (p.kgByColor != null && (typeof p.kgByColor !== 'object' || Object.values(p.kgByColor).some((k) => k != null && !(Number(k) >= 0)))) return `“${p.az}” profilinin rəngə görə çəkisi yanlışdır.`;
    }
    if (d.series.some((s) => !String(s.name || '').trim())) return 'Adı boş olan seriya var.';
    const L = d.layout;
    if (!L || !Array.isArray(L.templates) || !L.templates.length) return 'Etiket şablonu yoxdur.';
    for (const t of L.templates) {
      const nm = `“${t.name || t.id}” şablonu`;
      if (!t.id || !Array.isArray(t.rows) || !Array.isArray(t.cols) || !t.rows.length || !t.cols.length || !Array.isArray(t.cells)) return nm + ' zədələnib.';
      if ([...t.rows, ...t.cols].some((x) => !(Number(x) > 0))) return nm + ': sətir/sütun ölçüsü yanlışdır.';
      if (!(t.width >= 10 && t.height >= 10)) return nm + ': etiket ölçüsü yanlışdır.';
      for (const c of t.cells) if (!(c.r >= 0 && c.c >= 0 && c.r + (c.rs || 1) <= t.rows.length && c.c + (c.cs || 1) <= t.cols.length)) return nm + ': xana şəbəkədən kənara çıxır.';
    }
    if (new Set(L.templates.map((t) => t.id)).size !== L.templates.length) return 'Eyni ID-li iki şablon var.';
    return '';
  }

  /* ---------- images ---------- */
  async function processImage(file, { max = 1000, type = 'image/jpeg', crisp = false } = {}) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Yalnız PNG, JPG və ya WEBP şəkil seçin.');
    if (file.size > 15e6) throw new Error('Şəkil çox böyükdür (15 MB-dan az olmalıdır).');
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.imageSmoothingEnabled = !crisp;
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Şəkil çevrilə bilmədi'))), type, 0.88));
  }
  function addPending(path, blob) { S.pending.set(path, { blob, url: URL.createObjectURL(blob) }); return path; }
  function pickFile(accept) {
    return new Promise((res) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept;
      inp.onchange = () => res(inp.files[0] || null); inp.click();
    });
  }
  async function blobToB64(b) { return B64.bytesToB64(new Uint8Array(await b.arrayBuffer())); }

  /* ---------- status & tabs ---------- */
  function status() {
    const d = dirty();
    $('status').textContent = d ? 'Yayımlanmamış dəyişikliklər var' : 'Dəyişiklik yoxdur';
    $('status').classList.toggle('dirty', d);
    $('publishBtn').disabled = !d || !S.gh;
    $('publishBtn').title = S.gh ? '' : 'Yayımlamaq üçün GitHub token ilə daxil olun';
    $('discardBtn').disabled = !d;
  }
  function render() {
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === S.tab)));
    const v = $('view');
    if (S.tab === 'profiles') v.innerHTML = viewProfiles();
    else if (S.tab === 'series') v.innerHTML = viewSeries();
    else if (S.tab === 'shifts') v.innerHTML = viewShifts();
    else if (S.tab === 'weights') v.innerHTML = viewWeights();
    else if (S.tab === 'company') { v.innerHTML = viewCompany(); companyPreview(); }
    else if (S.tab === 'design') Designer.mount(v, designerCtx);
    else v.innerHTML = viewPairs(S.tab);
    $('main').classList.toggle('wide', S.tab === 'design');
    v.querySelectorAll('table.stack').forEach((t) => { const h = [...t.rows[0].cells].map((c) => c.textContent); [...t.tBodies[0].rows].forEach((r) => [...r.cells].forEach((c, i) => { c.dataset.l = h[i] || ''; })); });
    status();
  }

  /* ---------- Label designer (js/designer.js) ---------- */
  const designerCtx = {
    data: () => S.data, changed: () => status(), imgSrc, addPending, processImage, pickFile,
    msg: (t, k) => appMsg(t, k), captionNames: CAPTIONS,
  };

  /* ---------- Profiles ---------- */
  function viewProfiles() {
    const d = S.data, q = S.q.trim().toLocaleLowerCase('az');
    const sName = Object.fromEntries(d.series.map((s) => [s.id, s.name]));
    const rName = Object.fromEntries(d.rubbers.map((r) => [r.id, r.az]));
    const rows = d.profiles.filter((p) => (!S.filter || p.series === S.filter) && (!q || `${p.az} ${p.en} ${p.code}`.toLocaleLowerCase('az').includes(q)));
    return `<div class="tools">
      <select id="fSeries" aria-label="Seriya filtri"><option value="">Bütün seriyalar (${d.profiles.length})</option>${d.series.map((s) => `<option value="${esc(s.id)}"${s.id === S.filter ? ' selected' : ''}>${esc(s.name)} (${d.profiles.filter((p) => p.series === s.id).length})</option>`).join('')}</select>
      <input id="fQ" type="search" placeholder="Axtar: ad, kod…" value="${esc(S.q)}" aria-label="Axtar">
      <button class="pri" data-act="newProfile" type="button">+ Yeni profil</button></div>
      <div class="card" style="padding:6px 10px"><table class="stack"><thead><tr><th>Şəkil</th><th>Profil</th><th>İngiliscə</th><th>Seriya</th><th>Kod</th><th style="text-align:right">kq/m</th><th>Rezin</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td>${imgSrc(p.image) ? `<img class="thumb" src="${esc(imgSrc(p.image))}" alt="" loading="lazy">` : '<span class="nothumb">yoxdur</span>'}</td>
        <td><b>${esc(p.az)}</b></td><td>${esc(p.en)}</td><td>${esc(sName[p.series] || '?')}</td><td>${esc(p.code)}</td>
        <td class="num">${p.kgPerM != null && p.kgPerM !== '' ? esc(kgStr(p.kgPerM)) : '<span class="muted">—</span>'}${colorKgCount(p) ? `<br><span class="muted" style="font-size:12px">+ ${colorKgCount(p)} rəng</span>` : ''}</td><td>${esc(rName[p.rubber] || '?')}</td>
        <td class="act"><button type="button" data-act="editProfile" data-id="${esc(p.id)}">Redaktə</button> <button type="button" class="danger" data-act="delProfile" data-id="${esc(p.id)}">Sil</button></td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">Heç nə tapılmadı.</td></tr>'}
      </tbody></table></div>`;
  }

  let P = null; // profile being edited
  function openProfile(id) {
    const d = S.data;
    const src = d.profiles.find((p) => p.id === id);
    P = src ? { ...src, kgByColor: { ...(src.kgByColor || {}) } } : { id: uid('p'), series: S.filter || d.series[0]?.id, az: '', en: '', code: '-----', kgPerM: null, rubber: (d.rubbers.find((r) => r.id === 'r1') || d.rubbers[0] || {}).id, image: '' };
    P._new = !src;
    $('dlgTitle').textContent = src ? 'Profili redaktə et' : 'Yeni profil';
    $('pSeries').innerHTML = d.series.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    $('pRubber').innerHTML = d.rubbers.map((r) => `<option value="${esc(r.id)}">${esc(r.az)} — ${esc(r.en)}</option>`).join('');
    $('pSeries').value = P.series; $('pRubber').value = P.rubber;
    $('pAz').value = P.az; $('pEn').value = P.en; $('pCode').value = P.code; $('pKg').value = kgStr(P.kgPerM); $('pKg').classList.remove('bad');
    $('pKgColors').innerHTML = d.bodyColors.map((b) => `<div><label for="pKgC-${esc(b.id)}">${esc(b.az || '(adsız)')}</label><input id="pKgC-${esc(b.id)}" class="kgin" data-cid="${esc(b.id)}" type="text" inputmode="decimal" autocomplete="off" value="${esc(kgStr(P.kgByColor?.[b.id]))}"></div>`).join('');
    msg($('dlgMsg'), '');
    $('dlg').showModal(); dlgPreview();
  }
  function readDlg() {
    P.series = $('pSeries').value; P.rubber = $('pRubber').value; P.az = $('pAz').value.trim(); P.en = $('pEn').value.trim(); P.code = $('pCode').value.trim();
    P.kgPerM = parseKg($('pKg').value); $('pKg').classList.toggle('bad', Number.isNaN(P.kgPerM));
    const by = {}; P._bad = Number.isNaN(P.kgPerM);
    const ph = Number.isNaN(P.kgPerM) ? '' : kgStr(P.kgPerM);
    $('pKgColors').querySelectorAll('input[data-cid]').forEach((el) => {
      const k = parseKg(el.value); el.classList.toggle('bad', Number.isNaN(k)); el.placeholder = ph;
      if (Number.isNaN(k)) P._bad = true; else if (k != null) by[el.dataset.cid] = k;
    });
    if (Object.keys(by).length) P.kgByColor = by; else delete P.kgByColor;
  }
  function dlgPreview() {
    readDlg();
    const has = !!imgSrc(P.image);
    $('pImg').classList.toggle('hidden', !has); $('pNoImg').classList.toggle('hidden', has); $('pImgDel').disabled = !P.image;
    if (has) $('pImg').src = imgSrc(P.image);
    const { _new, _bad, ...clean } = P;
    miniPreview($('dlgPv'), { ...S.data, profiles: [clean] }, clean.id);
  }
  function miniPreview(box, data, profileId) {
    const st = { profileId, body: data.bodyColors[0]?.az, lamOut: data.laminations[0]?.az, lamIn: data.laminations[0]?.az, length: data.defaults?.length ?? 6, pieces: data.defaults?.pieces ?? 4, shift: data.shifts[0], date: new Date() };
    const p = data.profiles.find((x) => x.id === profileId) || {};
    box.innerHTML = E.labelHTML(data, E.labelValues(data, st), imgSrc(p.image), imgSrc);
    const lab = box.firstElementChild; E.fitAll(lab);
    const k = box.parentElement.clientWidth ? (box.parentElement.clientWidth - 24) / lab.offsetWidth : 1;
    lab.style.transform = `scale(${k})`; box.style.height = lab.offsetHeight * k + 'px';
  }

  /* ---------- Weight per body colour ---------- */
  function viewWeights() {
    const d = S.data, q = S.q.trim().toLocaleLowerCase('az'), C = d.bodyColors;
    const rows = d.profiles.filter((p) => (!S.filter || p.series === S.filter) && (!q || `${p.az} ${p.en} ${p.code}`.toLocaleLowerCase('az').includes(q)));
    const cell = (p, cid) => { const v = cid ? p.kgByColor?.[cid] : p.kgPerM;
      return `<td class="c"><input class="kgin" type="text" inputmode="decimal" autocomplete="off" data-pid="${esc(p.id)}" data-cid="${esc(cid)}" value="${esc(kgStr(v))}"${cid ? ` placeholder="${esc(kgStr(p.kgPerM))}"` : ''} aria-label="${esc(p.az)} — ${esc(cid ? (C.find((b) => b.id === cid) || {}).az : 'standart')}"></td>`; };
    return `<p class="muted">Brüt çəki = kq/m × ümumi uzunluq. Operator hansı gövdə rəngini seçsə, o rəngin çəkisi götürülür; rəng xanası boşdursa, standart çəki istifadə olunur (boz rəqəm). Rəqəmləri burada yazın və ya dəyişin, sonra “Yayımla”. Yeni rəng “Gövdə rəngləri” bölməsində əlavə olunur.</p>
      <div class="tools">
      <select id="fSeries" aria-label="Seriya filtri"><option value="">Bütün seriyalar (${d.profiles.length})</option>${d.series.map((s) => `<option value="${esc(s.id)}"${s.id === S.filter ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <input id="fQ" type="search" placeholder="Axtar: ad, kod…" value="${esc(S.q)}" aria-label="Axtar"></div>
      <div class="card wscroll" style="padding:6px 10px"><table class="list" id="wTable"><thead><tr><th>Profil</th><th class="c">Standart</th>${C.map((b) => `<th class="c">${esc(b.az || '(adsız)')}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((p) => `<tr><td><b>${esc(p.az)}</b></td>${cell(p, '')}${C.map((b) => cell(p, b.id)).join('')}</tr>`).join('')
      || `<tr><td colspan="${C.length + 2}" class="muted">Heç nə tapılmadı.</td></tr>`}
      </tbody></table></div><p class="muted">kq/m. Ondalıq üçün vergül və ya nöqtə yazmaq olar.</p>`;
  }
  function onKgInput(t) {
    const p = S.data.profiles.find((x) => x.id === t.dataset.pid); if (!p) return;
    const k = parseKg(t.value), cid = t.dataset.cid;
    t.classList.toggle('bad', Number.isNaN(k));
    if (Number.isNaN(k)) return;
    if (!cid) {
      p.kgPerM = k;
      t.closest('tr').querySelectorAll('input[data-cid]:not([data-cid=""])').forEach((el) => { el.placeholder = kgStr(k); });
    } else {
      const by = { ...(p.kgByColor || {}) };
      if (k == null) delete by[cid]; else by[cid] = k;
      if (Object.keys(by).length) p.kgByColor = by; else delete p.kgByColor;
    }
    status();
  }

  /* ---------- Series ---------- */
  function viewSeries() {
    const d = S.data;
    const T = d.layout.templates, defName = (T.find((t) => t.id === d.layout.default) || T[0] || {}).name || '';
    const tplSel = (s, i) => `<select data-bind="series.${i}.layout" aria-label="Etiket şablonu"><option value="">Əsas şablon (${esc(defName)})</option>${T.map((t) => `<option value="${esc(t.id)}"${t.id === s.layout ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`;
    return `<p class="muted">Seriya adı etiketin “Seriya adı” xanasına yazılır. Profilləri olan seriya silinə bilməz — əvvəl profilləri başqa seriyaya keçirin və ya silin. Hər seriya üçün ayrıca etiket şablonu seçmək olar (şablonlar “Etiket dizaynı” bölməsindədir).</p>
    <div class="card" style="padding:6px 10px"><table class="list"><thead><tr><th>Seriya adı</th><th>Etiket şablonu</th><th style="text-align:right">Profil sayı</th><th></th></tr></thead><tbody>
    ${d.series.map((s, i) => { const n = d.profiles.filter((p) => p.series === s.id).length; return `<tr><td><input data-bind="series.${i}.name" value="${esc(s.name)}" aria-label="Seriya adı"></td><td>${tplSel(s, i)}</td><td class="num">${n}</td>
      <td class="act">${moveBtns('series', i, d.series.length)} <button type="button" class="danger" data-act="del" data-list="series" data-i="${i}" ${n || d.series.length < 2 ? 'disabled title="Bu seriyada profil var"' : ''}>Sil</button></td></tr>`; }).join('')}
    </tbody></table></div><button type="button" class="add" data-act="add" data-list="series">+ Yeni seriya</button>`;
  }
  const moveBtns = (list, i, n) => `<button type="button" data-act="up" data-list="${list}" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Yuxarı">↑</button> <button type="button" data-act="down" data-list="${list}" data-i="${i}" ${i < n - 1 ? '' : 'disabled'} aria-label="Aşağı">↓</button>`;

  /* ---------- AZ/EN lists ---------- */
  function viewPairs(key) {
    const d = S.data, list = d[key], meta = LISTS[key];
    return `<p class="muted">${esc(meta.note)}</p><div class="card" style="padding:6px 10px"><table class="list"><thead><tr><th>Azərbaycanca</th><th>İngiliscə</th>${key === 'rubbers' ? '<th style="text-align:right">Profil</th>' : ''}<th></th></tr></thead><tbody>
    ${list.map((x, i) => { const used = key === 'rubbers' ? d.profiles.filter((p) => p.rubber === x.id).length : 0; return `<tr><td><input data-bind="${key}.${i}.az" value="${esc(x.az)}" aria-label="Azərbaycanca"></td><td><input data-bind="${key}.${i}.en" value="${esc(x.en)}" aria-label="İngiliscə"></td>
      ${key === 'rubbers' ? `<td class="num">${used}</td>` : ''}<td class="act">${moveBtns(key, i, list.length)} <button type="button" class="danger" data-act="del" data-list="${key}" data-i="${i}" ${used || list.length < 2 ? 'disabled' : ''}>Sil</button></td></tr>`; }).join('')}
    </tbody></table></div><button type="button" class="add" data-act="add" data-list="${key}">+ Əlavə et</button>`;
  }
  function viewShifts() {
    const l = S.data.shifts;
    return `<p class="muted">Etiketdə “Növbə / Turn” xanasına yazılır.</p><div class="card" style="padding:6px 10px"><table class="list"><thead><tr><th>Növbə</th><th></th></tr></thead><tbody>
    ${l.map((s, i) => `<tr><td><input data-bind="shifts.${i}" value="${esc(s)}" aria-label="Növbə"></td><td class="act">${moveBtns('shifts', i, l.length)} <button type="button" class="danger" data-act="del" data-list="shifts" data-i="${i}" ${l.length < 2 ? 'disabled' : ''}>Sil</button></td></tr>`).join('')}
    </tbody></table></div><button type="button" class="add" data-act="add" data-list="shifts">+ Əlavə et</button>`;
  }

  /* ---------- Company & label ---------- */
  function viewCompany() {
    const d = S.data, c = d.company;
    const inp = (path, label, type = 'text', extra = '') => `<div><label class="f" for="c_${path}">${esc(label)}</label><input id="c_${path}" data-bind="${path}" type="${type}" value="${esc(getPath(d, path) ?? '')}" ${extra}></div>`;
    return `<div class="sec">
      <div class="card sec"><h3>Alt hissə</h3><div class="grid2">${inp('company.phone', 'Telefon')}${inp('company.website', 'Sayt (etiketdə)')}</div>${inp('company.madeIn', 'Loqo altındakı yazı')}</div>
      <div class="media">
        <div class="card"><span class="f">Loqo</span>${imgSrc(c.logo) ? `<img src="${esc(imgSrc(c.logo))}" alt="Loqo">` : '<p class="muted">Loqo yoxdur</p>'}<button type="button" data-act="upLogo">Loqonu dəyiş</button></div>
        <div class="card"><span class="f">QR kod</span>${imgSrc(c.qr) ? `<img src="${esc(imgSrc(c.qr))}" alt="QR">` : '<p class="muted">QR yoxdur</p>'}
          ${inp('company.qrText', 'QR-in ünvanı (mətn)')}<div class="tools" style="margin:10px 0 0"><button type="button" data-act="genQr">Bu ünvandan QR yarat</button><button type="button" data-act="upQr">Şəkil yüklə</button></div></div>
      </div>
      <div class="card sec"><h3>Standart dəyərlər</h3><div class="grid2">
        ${inp('defaults.length', 'Standart uzunluq (m)', 'number', 'step="0.1" min="0"')}${inp('defaults.pieces', 'Bağlamada standart ədəd', 'number', 'step="1" min="1"')}</div>
        <p class="muted" style="margin:0">Etiketin ölçüsü, vurğu rəngi, xanaları və formatları (məs. çəki vahidi) “Etiket dizaynı” bölməsində dəyişdirilir.</p></div>
      <div class="card"><h3>Etiket mətnləri</h3><table class="list stack"><thead><tr><th>Xana</th><th>Azərbaycanca</th><th>İngiliscə</th></tr></thead><tbody>
        ${Object.entries(CAPTIONS).map(([k, n]) => `<tr><td>${esc(n)}</td><td><input data-bind="captions.${k}.0" value="${esc(d.captions[k]?.[0] ?? '')}" aria-label="${esc(n)} AZ"></td><td><input data-bind="captions.${k}.1" value="${esc(d.captions[k]?.[1] ?? '')}" aria-label="${esc(n)} EN"></td></tr>`).join('')}
      </tbody></table></div>
      <div class="card"><span class="f">Önizləmə</span><div class="mini"><div class="box" id="coPv"></div></div></div></div>`;
  }
  function companyPreview() {
    const box = $('coPv'); if (!box) return;
    const p = S.data.profiles.find((x) => x.image) || S.data.profiles[0];
    miniPreview(box, S.data, p?.id);
  }
  function genQr() {
    const text = String(S.data.company.qrText || '').trim();
    if (!text) { appMsg('Əvvəlcə QR üçün ünvan yazın.'); return; }
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), m = 2, cell = Math.max(4, Math.floor(600 / (n + m * 2)));
    const c = document.createElement('canvas'); c.width = c.height = (n + m * 2) * cell;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + m) * cell, (r + m) * cell, cell, cell);
    c.toBlob((b) => { S.data.company.qr = addPending(`images/qr-${Date.now().toString(36)}.png`, b); render(); appMsg('QR kod yaradıldı. Yayımlamağı unutmayın.', 'ok'); }, 'image/png');
  }

  /* ---------- events ---------- */
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) { S.tab = b.dataset.t; appMsg(''); render(); } });
  let pvT;
  $('view').addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'fQ') { S.q = t.value; const pos = t.selectionStart; render(); const f = $('fQ'); f.focus(); f.setSelectionRange(pos, pos); return; }
    if (t.classList.contains('kgin') && t.dataset.pid) { onKgInput(t); return; }
    if (t.dataset.bind) {
      let v = t.type === 'checkbox' ? t.checked : t.value;
      if (t.type === 'number') v = t.value === '' ? null : Number(t.value);
      setPath(S.data, t.dataset.bind, v); status();
      clearTimeout(pvT); pvT = setTimeout(companyPreview, 250);
    }
  });
  $('view').addEventListener('change', (e) => { if (e.target.id === 'fSeries') { S.filter = e.target.value; render(); } });
  $('view').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const a = b.dataset.act, d = S.data, list = b.dataset.list, i = +b.dataset.i;
    try {
      if (a === 'newProfile') openProfile(null);
      else if (a === 'editProfile') openProfile(b.dataset.id);
      else if (a === 'delProfile') {
        const p = d.profiles.find((x) => x.id === b.dataset.id);
        if (p && confirm(`“${p.az}” profili silinsin?`)) { d.profiles = d.profiles.filter((x) => x !== p); render(); }
      } else if (a === 'up' || a === 'down') {
        const l = d[list], j = a === 'up' ? i - 1 : i + 1; [l[i], l[j]] = [l[j], l[i]]; render();
      } else if (a === 'del') {
        const l = d[list]; const name = typeof l[i] === 'string' ? l[i] : (l[i].az || l[i].name);
        const cid = list === 'bodyColors' ? l[i].id : null;
        const nKg = cid ? d.profiles.filter((p) => p.kgByColor && p.kgByColor[cid] != null).length : 0;
        if (confirm(`“${name}” silinsin?` + (nKg ? `\n${nKg} profilin bu rəng üçün yazılmış çəkisi də silinəcək.` : ''))) {
          l.splice(i, 1);
          if (cid) for (const p of d.profiles) if (p.kgByColor && cid in p.kgByColor) { delete p.kgByColor[cid]; if (!Object.keys(p.kgByColor).length) delete p.kgByColor; }
          render();
        }
      } else if (a === 'add') {
        if (list === 'series') d.series.push({ id: uid('s'), name: 'YENİ SERİYA' });
        else if (list === 'shifts') d.shifts.push('');
        else if (list === 'rubbers') d.rubbers.push({ id: uid('r'), az: '', en: '' });
        else if (list === 'bodyColors') d.bodyColors.push({ id: uid('c'), az: '', en: '' });
        else d[list].push({ az: '', en: '' });
        render(); const ins = $('view').querySelectorAll('tbody tr:last-child input'); if (ins[0]) ins[0].focus();
      } else if (a === 'upLogo' || a === 'upQr') {
        const f = await pickFile('image/png,image/jpeg,image/webp'); if (!f) return;
        const blob = await processImage(f, { max: 700, type: 'image/png', crisp: a === 'upQr' });
        d.company[a === 'upLogo' ? 'logo' : 'qr'] = addPending(`images/${a === 'upLogo' ? 'logo' : 'qr'}-${Date.now().toString(36)}.png`, blob); render();
      } else if (a === 'genQr') genQr();
    } catch (err) { appMsg(err.message); }
  });

  // dialog
  ['pSeries', 'pRubber', 'pAz', 'pEn', 'pCode', 'pKg', 'pKgColors'].forEach((id) => $(id).addEventListener('input', dlgPreview));
  $('pImgBtn').addEventListener('click', () => $('pImgFile').click());
  $('pImgFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { P.image = addPending(`images/profiles/${P.id}-${Date.now().toString(36)}.jpg`, await processImage(f, { max: 1000 })); dlgPreview(); } catch (err) { msg($('dlgMsg'), err.message); }
  });
  $('pImgDel').addEventListener('click', () => { P.image = ''; dlgPreview(); });
  $('dlgCancel').addEventListener('click', () => $('dlg').close());
  $('dlgForm').addEventListener('submit', (e) => {
    readDlg();
    if (!P.az) { e.preventDefault(); msg($('dlgMsg'), 'Profilin adını yazın.'); return; }
    if (P._bad) { e.preventDefault(); msg($('dlgMsg'), 'Çəki düzgün deyil — yalnız rəqəm yazın (məs. 1,38).'); return; }
    const { _new, _bad, ...clean } = P;
    const idx = S.data.profiles.findIndex((x) => x.id === clean.id);
    if (idx >= 0) S.data.profiles[idx] = clean; else S.data.profiles.push(clean);
    render();
  });

  // top bar
  $('exportBtn').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.data, null, 1)], { type: 'application/json' }));
    const t = new Date(); a.download = `etiket-data-${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = E.ensureLayout(JSON.parse(await f.text())); const err = validate(d); if (err) throw new Error(err);
      if (!confirm('Cari məlumatlar idxal edilən faylla əvəz olunsun? (Yayımlayana qədər sayt dəyişməyəcək)')) return;
      S.data = d; Designer.reset(); render(); appMsg('Fayl idxal olundu. Yoxlayıb “Yayımla” düyməsini basın.', 'ok');
    } catch (err) { appMsg('İdxal alınmadı: ' + err.message); }
  });
  $('discardBtn').addEventListener('click', () => {
    if (!confirm('Bütün yayımlanmamış dəyişikliklər silinsin?')) return;
    S.data = JSON.parse(S.origStr); Designer.reset(); render(); appMsg('Dəyişikliklər ləğv olundu.', 'ok');
  });
  $('publishBtn').addEventListener('click', publish);

  async function publish() {
    const err = validate(S.data); if (err) { appMsg(err); return; }
    const busy = $('busy'); busy.classList.remove('hidden'); $('busyTxt').textContent = 'Yayımlanır…';
    try {
      const gh = S.gh, head = await gh.head();
      if (head !== S.head) {
        const cur = await gh.readText('data/data.json', head);
        if (cur.sha !== S.dataSha) throw new Error('Siz redaktə edərkən başqa biri məlumatları dəyişib. Dəyişikliklərinizi “JSON ixrac” ilə saxlayın, səhifəni yeniləyin və yenidən idxal edin.');
      }
      const d = S.data; d.version = (d.version || 0) + 1; d.updatedAt = new Date().toISOString();
      const refs = refImages(d);
      const files = [{ path: 'data/data.json', b64: B64.textToB64(JSON.stringify(d, null, 1) + '\n') }];
      for (const [path, p] of S.pending) if (refs.has(path)) files.push({ path, b64: await blobToB64(p.blob) });
      const remove = [...S.origImages].filter((p) => !refs.has(p) && /^images\//.test(p) && !S.pending.has(p));
      const message = `Admin: məlumatlar yeniləndi (v${d.version})`;
      let sha;
      try { sha = await gh.commit({ parent: head, files, remove, message }); } catch (e2) {
        if (e2.status === 422 && remove.length) sha = await gh.commit({ parent: head, files, remove: [], message }); else throw e2;
      }
      S.head = sha; S.dataSha = (await gh.readText('data/data.json', sha)).sha;
      S.origStr = JSON.stringify(d); S.origImages = refs;
      render();
      appMsg('Yayımlandı ✓ Sayt 1–2 dəqiqə ərzində yenilənəcək.', 'ok');
    } catch (e) {
      appMsg('Yayımlamaq alınmadı: ' + (e.status === 401 ? 'token etibarsızdır və ya müddəti bitib.' : e.message));
    } finally { busy.classList.add('hidden'); status(); }
  }

  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- login ---------- */
  function storedCred() {
    try { return JSON.parse(sessionStorage.getItem(CRED) || localStorage.getItem(CRED) || 'null'); } catch { return null; }
  }
  function guessRepo() {
    const h = location.hostname;
    if (!h.endsWith('.github.io')) return {};
    const owner = h.split('.')[0], seg = location.pathname.split('/').filter(Boolean)[0];
    return { owner, repo: seg && !seg.endsWith('.html') ? seg : `${owner}.github.io` };
  }
  async function login(c, remember) {
    const gh = new GitHub(c);
    await gh.connect();
    const head = await gh.head();
    const f = await gh.readText('data/data.json', head);
    const d = JSON.parse(f.text);
    S.gh = gh; S.head = head; S.dataSha = f.sha; setLoaded(d);
    const store = { owner: c.owner, repo: c.repo, branch: c.branch, token: c.token };
    try {
      sessionStorage.setItem(CRED, JSON.stringify(store));
      if (remember) localStorage.setItem(CRED, JSON.stringify(store));
    } catch { /* ignore */ }
    showApp();
  }
  function showApp() {
    $('loginForm').classList.add('hidden'); $('app').classList.remove('hidden'); $('logout').classList.remove('hidden');
    render();
    if (!S.gh) appMsg('Token olmadan açılıb: dəyişiklikləri yalnız “JSON ixrac” ilə saxlaya bilərsiniz.', 'warn');
  }
  $('logout').addEventListener('click', () => {
    if (dirty() && !confirm('Yayımlanmamış dəyişikliklər itəcək. Çıxılsın?')) return;
    try { sessionStorage.removeItem(CRED); localStorage.removeItem(CRED); } catch { /* ignore */ }
    S.origStr = JSON.stringify(S.data); location.reload();
  });
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = { owner: $('gOwner').value.trim(), repo: $('gRepo').value.trim(), branch: $('gBranch').value.trim(), token: $('gToken').value.trim() };
    msg($('loginMsg'), '');
    try { await login(c, $('gRemember').checked); } catch (err) {
      msg($('loginMsg'), err.status === 401 ? 'Token yanlışdır və ya müddəti bitib.' : err.status === 404 ? 'Repozitoriya tapılmadı və ya token-in ona girişi yoxdur.' : err.message);
    }
  });
  $('offline').addEventListener('click', async () => {
    try { const d = await E.loadData(); S.gh = null; setLoaded(d); showApp(); } catch (err) { msg($('loginMsg'), err.message); }
  });

  const g = guessRepo(), sc = storedCred();
  $('gOwner').value = sc?.owner || g.owner || ''; $('gRepo').value = sc?.repo || g.repo || ''; $('gBranch').value = sc?.branch || '';
  if (sc?.token) login(sc, false).catch((err) => { $('gToken').value = ''; msg($('loginMsg'), 'Avtomatik giriş alınmadı: ' + err.message); });
}
