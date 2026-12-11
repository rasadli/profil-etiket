'use strict';
/* On-page number pad for touch monitors on desktop PCs (Windows often shows no on-screen
   keyboard there). Phones and tablets keep their own number keyboard. The pad opens when a
   number field is touched, or with the ⌨ button next to the field. Keys go through the same
   'input' event as typing, so the digits-only filter and the preview work unchanged. */
{
  const ua = navigator.userAgent || '';
  const MOBILE = !!(navigator.userAgentData && navigator.userAgentData.mobile)
    || /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
    || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // iPadOS reports itself as a Mac
  const FIELDS = ['length', 'pieces', 'copies'];
  document.documentElement.classList.toggle('np-mobile', MOBILE); // phones: no ⌨ button
  const $ = (id) => document.getElementById(id);

  const pad = document.createElement('div');
  pad.id = 'numpad'; pad.className = 'numpad hidden';
  pad.setAttribute('role', 'dialog'); pad.setAttribute('aria-label', 'Rəqəm klaviaturası');
  pad.innerHTML = `<div class="np-head"><span class="np-name"></span><output class="np-val"></output></div>
    <div class="np-keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'del'].map((k) => k === 'del'
    ? '<button type="button" data-k="del" aria-label="Sil">⌫</button>'
    : `<button type="button" data-k="${k}"${k === '.' ? ' aria-label="Onluq nöqtə"' : ''}>${k === '.' ? ',' : k}</button>`).join('')}
    <button type="button" data-k="clear" class="np-wide">Təmizlə</button><button type="button" data-k="ok" class="pri np-wide">OK</button></div>`;
  document.body.appendChild(pad);

  let el = null, fresh = false;
  const label = (f) => (document.querySelector(`label[for="${f.id}"]`) || {}).textContent || '';

  function show() { pad.querySelector('.np-val').textContent = el.value || '0'; }
  // Bring the field above the pad. Not during the tap that opened it: the browser sends that
  // tap's mouse events to the old screen position, so they would hit the control below.
  function reveal() { if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); }
  function open(f, now) {
    el = f; fresh = true;
    f.setAttribute('inputmode', 'none'); // keep the Windows keyboard closed while the pad is used
    pad.querySelector('.np-name').textContent = label(f);
    pad.querySelector('[data-k="."]').disabled = f.dataset.dec !== '1';
    pad.classList.remove('hidden');
    document.body.classList.add('np-open');
    FIELDS.forEach((id) => $(id).classList.toggle('np-cur', $(id) === f));
    show();
    if (now) reveal();
  }
  function close() {
    if (!el) return;
    pad.classList.add('hidden'); document.body.classList.remove('np-open');
    el.classList.remove('np-cur'); el.setAttribute('inputmode', el.dataset.im);
    el.blur(); el = null;
  }
  function set(v) {
    const max = el.maxLength > 0 ? el.maxLength : 12;
    el.value = v.slice(0, max);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    show();
  }
  function key(k) {
    if (!el) return;
    if (k === 'ok') { close(); return; }
    if (k === 'clear') { fresh = false; set(''); return; }
    if (k === 'del') { set(fresh ? '' : el.value.slice(0, -1)); fresh = false; return; }
    const base = fresh ? '' : el.value; fresh = false;
    if (k === '.' && base.includes('.')) return;
    set(base === '' && k === '.' ? '0.' : base + k);
  }

  // keep the focus in the field while pressing pad keys
  pad.addEventListener('pointerdown', (e) => e.preventDefault());
  pad.addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) key(b.dataset.k); });

  for (const id of FIELDS) {
    const f = $(id);
    f.dataset.im = f.getAttribute('inputmode') || '';
    if (id === 'length') f.dataset.dec = '1';
    // a finger or pen on a desktop PC → our pad instead of the system keyboard
    f.addEventListener('pointerdown', (e) => {
      if (MOBILE || (e.pointerType !== 'touch' && e.pointerType !== 'pen')) return;
      f.setAttribute('inputmode', 'none');
      open(f, false);
    });
    f.addEventListener('click', () => { if (el === f) reveal(); });
    // ⌨ button (PCs only): opens the pad even if the touch screen reports itself as a mouse
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'np-btn'; b.textContent = '⌨';
    b.setAttribute('aria-label', label(f) + ' — rəqəm klaviaturası');
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (el === f) close(); else { f.focus({ preventScroll: true }); open(f, true); } });
    const wrap = document.createElement('div'); wrap.className = 'np-field';
    f.parentNode.insertBefore(wrap, f); wrap.append(f, b);
  }

  // close: tap elsewhere, Escape, Enter, or focus moving to another control
  document.addEventListener('pointerdown', (e) => {
    if (el && !pad.contains(e.target) && !e.target.closest('.np-field')) close();
  });
  document.addEventListener('keydown', (e) => { if (el && (e.key === 'Escape' || e.key === 'Enter')) { if (e.key === 'Enter') e.preventDefault(); close(); } });
  document.addEventListener('focusin', (e) => { if (el && e.target !== el && !pad.contains(e.target)) close(); });
  // physical typing still works and updates the pad display
  document.addEventListener('input', (e) => { if (el && e.target === el) { fresh = false; show(); } });
  window.addEventListener('beforeprint', close);
}
