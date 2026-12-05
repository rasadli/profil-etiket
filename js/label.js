'use strict';
{
  const E = window.Etiket;
  const $ = (id) => document.getElementById(id);
  const KEY = 'etiket.selection.v1';
  let data = null;

  const opt = (value, text, sel) => `<option value="${E.esc(value)}"${sel ? ' selected' : ''}>${E.esc(text)}</option>`;
  const fill = (el, items, cur) => { el.innerHTML = items.map(([v, t]) => opt(v, t, v === cur)).join(''); if (cur != null && el.value !== cur && items.length) el.selectedIndex = 0; };

  function saved() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
  function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ignore */ } }

  function state() {
    return {
      seriesId: $('series').value, profileId: $('profile').value, body: $('body').value,
      lamOut: $('lamOut').value, lamIn: $('lamIn').value,
      length: parseFloat(String($('length').value).replace(',', '.')),
      pieces: parseInt($('pieces').value, 10), shift: $('shift').value,
    };
  }

  function fillProfiles(cur) {
    const sid = $('series').value;
    fill($('profile'), data.profiles.filter((p) => p.series === sid).map((p) => [p.id, p.az]), cur);
  }

  function init(sv) {
    fill($('series'), data.series.map((s) => [s.id, s.name]), sv.seriesId);
    fillProfiles(sv.profileId);
    const pairs = (l) => l.map((x) => [x.az, x.en ? `${x.az} — ${x.en}` : x.az]);
    fill($('body'), pairs(data.bodyColors), sv.body);
    fill($('lamOut'), data.laminations.map((x) => [x.az, x.az]), sv.lamOut);
    fill($('lamIn'), data.laminations.map((x) => [x.az, x.az]), sv.lamIn);
    fill($('shift'), data.shifts.map((s) => [s, s]), sv.shift);
    $('length').value = sv.length ?? data.defaults?.length ?? 6;
    $('pieces').value = sv.pieces ?? data.defaults?.pieces ?? 4;
  }

  function render() {
    if (!data) return;
    const st = state();
    save(st);
    const v = E.labelValues(data, { ...st, date: new Date() });
    const p = data.profiles.find((x) => x.id === st.profileId) || {};
    const tpl = E.pickTemplate(data, v.seriesId);
    const w = +tpl?.width || 100, h = +tpl?.height || 76;
    const page = `@page{size:${w}mm ${h}mm;margin:0}`;
    if ($('pageSize').textContent !== page) $('pageSize').textContent = page;
    $('pv').innerHTML = E.labelHTML(data, v, E.safeSrc(p.image), null, tpl);
    const lab = $('pv').firstElementChild;
    E.fitAll(lab);
    scale();
    $('sTotal').textContent = E.fieldText(tpl, 'total', v) || '—';
    $('sKg').textContent = p.kgPerM ? String(p.kgPerM).replace('.', ',') : '—';
    $('sW').textContent = E.fieldText(tpl, 'weight', v) || (v.raw.weight != null ? Math.round(v.raw.weight) + ' kq' : '—');
    const warns = [];
    if (!p.id) warns.push('Bu seriyada profil yoxdur.');
    else {
      if (!p.kgPerM) warns.push('Bu profil üçün çəki (kq/m) daxil edilməyib — brüt çəki boş çıxacaq.');
      if (!p.image) warns.push('Bu profilin şəkli yoxdur.');
    }
    if (!(st.length > 0)) warns.push('Uzunluğu düzgün daxil edin.');
    $('warn').textContent = warns.join(' ');
    $('warn').classList.toggle('hidden', !warns.length);
  }

  // Scale the true-size label (in mm) to fill the preview area.
  function scale() {
    const lab = $('pv').firstElementChild; if (!lab) return;
    const avail = $('pvbox').parentElement.clientWidth - 48;
    const w = lab.offsetWidth, h = lab.offsetHeight;
    const k = Math.max(0.5, Math.min(avail / w, 2.6));
    lab.style.transform = `scale(${k})`;
    $('pvbox').style.width = w * k + 'px';
    $('pvbox').style.height = h * k + 'px';
  }

  async function doPrint(ev) {
    ev.preventDefault();
    const n = parseInt($('copies').value, 10);
    const msg = $('printMsg');
    if (!(n >= 1 && n <= 500)) {
      msg.textContent = 'Çap sayını düzgün daxil edin! (1–500)'; msg.classList.remove('hidden'); $('copies').focus(); return;
    }
    msg.classList.add('hidden');
    render(); // fresh date/time, like Excel NOW()
    const one = $('pv').firstElementChild.cloneNode(true);
    one.style.transform = '';
    const area = $('printArea');
    area.innerHTML = '';
    for (let i = 0; i < n; i++) area.appendChild(one.cloneNode(true));
    await Promise.all([...area.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
    window.print();
  }

  window.addEventListener('afterprint', () => { $('printArea').innerHTML = ''; $('copies').value = 0; });

  $('series').addEventListener('change', () => { fillProfiles(null); render(); });
  ['profile', 'body', 'lamOut', 'lamIn', 'shift'].forEach((id) => $(id).addEventListener('change', render));
  ['length', 'pieces'].forEach((id) => $(id).addEventListener('input', render));
  $('f').addEventListener('submit', doPrint);
  const ro = new ResizeObserver(scale); ro.observe($('pvbox').parentElement);
  setInterval(() => { if (!document.hidden && data) render(); }, 30000);

  E.loadData().then((d) => {
    data = d; init(saved()); render(); $('loadMsg').classList.add('hidden');
  }).catch((e) => {
    $('loadMsg').className = 'msg err';
    $('loadMsg').textContent = 'Məlumatlar yüklənmədi: ' + e.message + '. Saytı GitHub Pages və ya veb-server üzərindən açın (fayl kimi yox).';
  });
}
