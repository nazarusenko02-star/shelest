/* =========================================================
   SHELEST — page logic: header, menu, signature, hours
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MENU = window.SHELEST_MENU || { imgBase: '', categories: [] };
  const IMG = MENU.imgBase || '';

  /* ---------- Toast (shared) ---------- */
  let toastTimer;
  window.ShelestUI = {
    toast(msg) {
      const el = $('#toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('is-on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('is-on'), 2800);
    }
  };

  /* ---------- Header ---------- */
  function initHeader() {
    const header = $('#header');
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 30);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    const burger = $('#burger'), nav = $('#nav');
    burger.addEventListener('click', () => {
      const open = !nav.classList.contains('is-open');
      nav.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', String(open));
    });
    $$('.nav__link').forEach((a) => a.addEventListener('click', () => {
      nav.classList.remove('is-open');
      burger.setAttribute('aria-expanded', 'false');
    }));

    // active link on scroll
    const links = $$('.nav__link');
    const map = { home: 0, signature: 1, menu: 1, about: 2, reviews: 3, contacts: 4 };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const i = map[en.target.id];
        if (i == null) return;
        links.forEach((l, k) => l.classList.toggle('is-active', k === i));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    ['home', 'signature', 'menu', 'about', 'reviews', 'contacts'].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }

  /* ---------- Opening hours (Europe/Kyiv) ---------- */
  const HOURS = { 0: [9, 21], 1: [8, 21], 2: [8, 21], 3: [8, 21], 4: [8, 21], 5: [8, 21], 6: [9, 21] };
  function kyivNow() {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kyiv', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    const get = (t) => (parts.find((p) => p.type === t) || {}).value;
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    return { day, h: +get('hour') + (+get('minute')) / 60 };
  }
  function initHours() {
    let now;
    try { now = kyivNow(); } catch (e) { const d = new Date(); now = { day: d.getDay(), h: d.getHours() + d.getMinutes() / 60 }; }
    const [o, c] = HOURS[now.day];
    const open = now.h >= o && now.h < c;
    let text;
    if (open) text = c - now.h <= 1 ? `Відчинено · зачиняємось о ${c}:00` : `Відчинено до ${c}:00`;
    else {
      const nextDay = now.h < o ? now.day : (now.day + 1) % 7;
      const when = nextDay === now.day ? 'сьогодні' : 'завтра';
      text = `Зачинено · відкриємось ${when} о ${String(HOURS[nextDay][0]).padStart(2, '0')}:00`;
    }
    ['#openBadgeHeader', '#openBadgeFooter'].forEach((s) => {
      const b = $(s); if (!b) return;
      b.classList.toggle('is-closed', !open);
      $('span', b).textContent = text;
    });
    $$('#hoursList li').forEach((li) => li.classList.toggle('is-today', +li.dataset.day === now.day));
  }

  /* ---------- Helpers ---------- */
  function plateHtml(it, cls) {
    const em = it.ing && it.ing[0] ? it.ing[0][0] : '🍽️';
    const inner = it.img ? `<img src="${esc(IMG + it.img)}" alt="${esc(it.n)}" loading="lazy" />` : `<div class="ph" aria-hidden="true">${esc(em)}</div>`;
    return `<span class="${cls}">${inner}</span>`;
  }
  function findItem(name) {
    for (const c of MENU.categories) {
      const i = c.items.findIndex((it) => it.n === name);
      if (i > -1) return { cat: c, index: i };
    }
    return null;
  }
  function openByName(name) {
    const f = findItem(name);
    if (f && window.ShelestViewer) window.ShelestViewer.open(f.cat, f.index, f.cat.items);
  }

  /* ---------- Signature ---------- */
  const SIGNATURE = ['Білковий омлет з тунцем', 'Тост Бенедикт','Вафбургер з телятиною та беконом', 'Лосось з рисом і лаймовим каррі'];
  function initSignature() {
    const grid = $('#signatureGrid');
    if (!grid) return;
    const items = SIGNATURE.map(findItem).filter(Boolean);
    grid.innerHTML = items.map(({ cat, index }, k) => {
      const it = cat.items[index];
      return `<button class="sig-card reveal" style="transition-delay:${k * 90}ms" data-name="${esc(it.n)}" aria-label="Відкрити в 3D: ${esc(it.n)}">
        ${it.tag ? `<span class="sig-card__tag">${esc(it.tag)}</span>` : ''}
        ${plateHtml(it, 'sig-card__plate')}
        <h3>${esc(it.n)}</h3>
        <p>${esc(it.d)}</p>
        <span class="sig-card__foot"><span class="sig-card__price">${it.p} ₴</span><span class="sig-card__3d">3D</span></span>
      </button>`;
    }).join('');
    grid.addEventListener('click', (e) => { const b = e.target.closest('.sig-card'); if (b) openByName(b.dataset.name); });
  }

  /* ---------- Menu ---------- */
  let activeCat = null;
  function initMenu() {
    const tabs = $('#menuTabs'), grid = $('#menuGrid'), sub = $('#menuSubtitle'), search = $('#menuSearch');
    if (!tabs || !MENU.categories.length) return;
    activeCat = MENU.categories[0];

    tabs.innerHTML = MENU.categories.map((c, i) =>
      `<button class="tab${i === 0 ? ' is-active' : ''}" role="tab" aria-selected="${i === 0}" data-id="${esc(c.id)}">${esc(c.name)}<span class="tab__count">${c.items.length}</span></button>`
    ).join('');

    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('.tab'); if (!b) return;
      search.value = '';
      selectCat(b.dataset.id);
      b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });

    function selectCat(id) {
      activeCat = MENU.categories.find((c) => c.id === id) || MENU.categories[0];
      $$('.tab', tabs).forEach((t) => { const on = t.dataset.id === activeCat.id; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', String(on)); });
      sub.textContent = activeCat.subtitle || '';
      draw(activeCat.items.map((it, i) => ({ it, cat: activeCat, i })), activeCat.kind === 'extras');
      // the "open in 3D" note only makes sense for food tabs
      const note = $('#menuNote');
      if (note) note.hidden = ['coffee', 'drinks', 'wine', 'extras'].includes(activeCat.kind);
    }

    function draw(rows, asExtras) {
      grid.classList.remove('is-swapping'); void grid.offsetWidth; grid.classList.add('is-swapping');
      if (!rows.length) { grid.innerHTML = `<p class="menu__empty">Нічого не знайдено — спробуйте інше слово</p>`; return; }
      if (asExtras) {
        grid.innerHTML = `<div class="extras">${rows.map(({ it, cat, i }) =>
          `<button class="extra" data-cat="${esc(cat.id)}" data-i="${i}"><span class="extra__name">${esc(it.n)}</span>${it.w ? `<span class="extra__w">${esc(it.w)}</span>` : ''}<span class="extra__dots"></span><span class="extra__price">${it.p} ₴</span></button>`
        ).join('')}</div>`;
        return;
      }
      grid.innerHTML = rows.map(({ it, cat, i }, k) => {
        const wine = ['coffee', 'drinks', 'wine'].includes(cat.kind);   // all drinks: plain card, no 3D viewer
        const tag = wine ? 'div' : 'button';
        const attrs = wine
          ? `aria-label="${esc(it.n)}, ${it.p} гривень"`
          : `data-cat="${esc(cat.id)}" data-i="${i}" aria-label="${esc(it.n)}, ${it.p} гривень. Відкрити в 3D"`;
        return `
        <${tag} class="dish${wine ? ' dish--static' : ''}" style="animation-delay:${Math.min(k, 12) * 45}ms" ${attrs}>
          ${plateHtml(it, wine ? 'dish__photo' : 'dish__plate')}
          <span class="dish__body">
            ${it.tag ? `<span class="dish__tag">${esc(it.tag)}</span>` : ''}
            <span class="dish__name">${esc(it.n)}</span>
            <span class="dish__desc">${esc(it.d)}</span>
            <span class="dish__foot"><span class="dish__price">${it.p} ₴${it.w ? `<small>${esc(it.w)}</small>` : ''}</span>${wine ? '' : '<span class="dish__3d">◎ 3D</span>'}</span>
          </span>
        </${tag}>`;
      }).join('');
    }

    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      const cat = MENU.categories.find((c) => c.id === b.dataset.cat);
      if (cat && window.ShelestViewer) window.ShelestViewer.open(cat, +b.dataset.i, cat.items);
    });

    let st;
    search.addEventListener('input', () => {
      clearTimeout(st);
      st = setTimeout(() => {
        const q = search.value.trim().toLowerCase();
        if (!q) { selectCat(activeCat.id); return; }
        const rows = [];
        MENU.categories.forEach((cat) => cat.items.forEach((it, i) => {
          const hay = (it.n + ' ' + (it.d || '') + ' ' + (it.ing || []).map((p) => p[1]).join(' ')).toLowerCase();
          if (hay.includes(q)) rows.push({ it, cat, i });
        }));
        $$('.tab', tabs).forEach((t) => t.classList.remove('is-active'));
        sub.textContent = rows.length ? `Знайдено: ${rows.length}` : '';
        draw(rows, false);
      }, 160);
    });

    selectCat(activeCat.id);
  }

  /* ---------- Reveal on scroll ---------- */
  function initReveal() {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    }), { threshold: 0.12 });
    $$('.reveal').forEach((el) => io.observe(el));
  }

  /* ---------- Boot ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    initHeader();
    initHours();
    setInterval(initHours, 60 * 1000);
    initSignature();
    initMenu();
    initReveal();
    const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
    const hp = $('#heroPlate'); if (hp) hp.addEventListener('click', () => openByName('Білковий омлет з тунцем'));

    if (window.ShelestAuth && window.ShelestAuth.init) {
      Promise.resolve(window.ShelestAuth.init())
        .catch((e) => console.warn('Auth init failed', e))
        .then(() => { if (window.ShelestReviews && window.ShelestReviews.init) window.ShelestReviews.init(); });
    } else if (window.ShelestReviews && window.ShelestReviews.init) {
      window.ShelestReviews.init();
    }
  });
})();
