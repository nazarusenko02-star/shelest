/* =========================================================================
   Shelest — відгуки гостей
   -------------------------------------------------------------------------
   Рендерить у #reviewsRoot. Firebase-режим → колекція Firestore 'reviews'
   (id документа = uid автора, тож один відгук на гостя). Демо-режим →
   localStorage. Жодних вигаданих відгуків.
   Публічний API: window.ShelestReviews.init()
   ========================================================================= */
(function () {
  'use strict';

  var CFG = window.SHELEST_CONFIG || {};
  var GOOGLE_URL = CFG.googleReviewsUrl || 'https://www.google.com/maps/search/?api=1&query=Shelest+Cherkasy';
  var LS_KEY = 'shelest:demo:reviews';
  var PAGE = 6;
  var MIN_LEN = 10;
  var MAX_LEN = 600;
  var CLAMP_LEN = 320;
  var LABELS = ['', 'Погано', 'Так собі', 'Добре', 'Дуже добре', 'Чудово'];

  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2.6l2.83 5.93 6.5.86-4.76 4.5 1.2 6.45L12 17.2l-5.77 3.14 1.2-6.45-4.76-4.5 6.5-.86z"/></svg>';
  var LEAF = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M38 9C22 9 11 17 11 30c0 3 .7 5.6 2 7.8C16 26 24 20 31 17c-7 5-12.5 11-15.4 20.5C18 39 20.7 40 24 40c11 0 16-11 14-31z" fill="currentColor"/></svg>';
  var ARROW = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M7 17L17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CLOSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>';

  var A = null;   // ShelestAuth
  var ui = null;  // ShelestAuth.ui
  var h = null;
  var root = null;
  var started = false;
  var firstPaint = true;

  var state = {
    reviews: [],
    loaded: false,
    error: '',
    visible: PAGE,
    user: null,
    expanded: {},
    syncKey: ''
  };

  /* ------------------------------------------------------------------ */
  /*  Утиліти                                                            */
  /* ------------------------------------------------------------------ */
  function charLen(s) { return Array.from(s || '').length; }
  function cleanText(s) {
    return String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function pluralReviewsGen(n) { // «на основі N …»
    var m10 = n % 10, m100 = n % 100;
    return (m10 === 1 && m100 !== 11) ? 'відгуку' : 'відгуків';
  }
  function pluralReviews(n) { // «N відгук/відгуки/відгуків»
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'відгук';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'відгуки';
    return 'відгуків';
  }
  function starWord(n) {
    if (n === 1) return 'зірка';
    if (n >= 2 && n <= 4) return 'зірки';
    return 'зірок';
  }
  var dateFmt = null;
  function fmtDate(ms) {
    try {
      if (!dateFmt) dateFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
      return dateFmt.format(new Date(ms)).replace(/\s*р\.?\s*$/, '');
    } catch (e) { return new Date(ms).toLocaleDateString(); }
  }
  function isoDate(ms) { try { return new Date(ms).toISOString().slice(0, 10); } catch (e) { return ''; } }
  function tsToMs(v) {
    if (!v) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    var t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  function normalize(id, d) {
    if (!d) return null;
    var rating = Math.round(Number(d.rating));
    if (!(rating >= 1 && rating <= 5)) return null;
    var text = cleanText(d.text).slice(0, MAX_LEN * 2);
    if (!text) return null;
    return {
      id: String(id || d.uid || ''),
      uid: String(d.uid || ''),
      name: String(d.name || '').trim().slice(0, 80) || 'Гість',
      avatar: ui.isSafeImage(d.avatar) ? d.avatar : '',
      rating: rating,
      text: text,
      createdAt: tsToMs(d.createdAt) || Date.now(),
      updatedAt: tsToMs(d.updatedAt)
    };
  }
  function sortReviews() { state.reviews.sort(function (a, b) { return b.createdAt - a.createdAt; }); }
  function myReview() {
    if (!state.user) return null;
    for (var i = 0; i < state.reviews.length; i++) if (state.reviews[i].uid === state.user.uid) return state.reviews[i];
    return null;
  }
  function stats() {
    var n = state.reviews.length, sum = 0, dist = [0, 0, 0, 0, 0, 0];
    state.reviews.forEach(function (r) { sum += r.rating; dist[r.rating]++; });
    return { n: n, avg: n ? sum / n : 0, dist: dist };
  }
  function svg(markup, cls) { return h('span', { class: cls || 'rv-ico', 'aria-hidden': 'true', html: markup }); }

  /* ------------------------------------------------------------------ */
  /*  Сховище                                                            */
  /* ------------------------------------------------------------------ */
  function isFirebase() { return A.mode === 'firebase'; }
  function readDemo() {
    try { var v = JSON.parse(localStorage.getItem(LS_KEY) || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function writeDemo(list) { localStorage.setItem(LS_KEY, JSON.stringify(list)); }
  function loadDemo() {
    state.reviews = readDemo().map(function (r) { return normalize(r.id || r.uid, r); }).filter(Boolean);
    sortReviews();
    state.loaded = true;
    state.error = '';
  }

  function listen() {
    if (isFirebase()) {
      var db = A.db();
      if (!db) {
        state.loaded = true;
        state.error = 'Відгуки тимчасово недоступні. Спробуйте пізніше.';
        render();
        return;
      }
      db.collection('reviews').orderBy('createdAt', 'desc').limit(300).onSnapshot(function (snap) {
        state.reviews = snap.docs.map(function (doc) {
          return normalize(doc.id, doc.data({ serverTimestamps: 'estimate' }));
        }).filter(Boolean);
        sortReviews();
        state.loaded = true;
        state.error = '';
        syncAuthorMeta();
        render();
      }, function (err) {
        console.error('[Shelest] Reviews listener', err);
        state.loaded = true;
        state.error = 'Не вдалося завантажити відгуки. Спробуйте оновити сторінку.';
        render();
      });
    } else {
      loadDemo();
      window.addEventListener('storage', function (e) {
        if (e.key === LS_KEY) { loadDemo(); render(); }
      });
      render();
    }
  }

  function authorMeta(u) {
    return {
      name: String(u.name || '').trim().slice(0, 80) || ui.firstName(u) || 'Гість',
      avatar: ui.isSafeImage(u.avatar) ? u.avatar : ''
    };
  }

  function saveReview(rating, text) {
    var u = A.user;
    if (!u) return Promise.reject(new Error('not-signed-in'));
    var meta = authorMeta(u);
    var data = { uid: u.uid, name: meta.name, avatar: meta.avatar, rating: rating, text: text };
    var existing = myReview();

    if (isFirebase()) {
      var fb = A.firebase(), db = A.db();
      if (!fb || !db) return Promise.reject(new Error('firebase-unavailable'));
      var ts = fb.firestore.FieldValue.serverTimestamp();
      var ref = db.collection('reviews').doc(u.uid);
      return existing
        ? ref.set(Object.assign(data, { updatedAt: ts }), { merge: true })
        : ref.set(Object.assign(data, { createdAt: ts }));
    }
    return new Promise(function (resolve, reject) {
      try {
        var list = readDemo(), now = Date.now(), found = false;
        list = list.map(function (r) {
          if (r && r.uid === u.uid) { found = true; return Object.assign({}, r, data, { updatedAt: now }); }
          return r;
        });
        if (!found) list.push(Object.assign({ id: u.uid, createdAt: now }, data));
        writeDemo(list);
        loadDemo();
        render();
        resolve();
      } catch (e) { reject(e); }
    });
  }

  function deleteReview(r) {
    if (isFirebase()) {
      var db = A.db();
      if (!db) return Promise.reject(new Error('firebase-unavailable'));
      return db.collection('reviews').doc(r.id).delete();
    }
    return new Promise(function (resolve, reject) {
      try {
        writeDemo(readDemo().filter(function (x) { return x && x.uid !== r.uid; }));
        loadDemo();
        render();
        resolve();
      } catch (e) { reject(e); }
    });
  }

  // Якщо гість змінив ім'я чи фото в профілі — оновлюємо підпис у його відгуку.
  function syncAuthorMeta() {
    var u = state.user, mine = myReview();
    if (!u || !mine || !state.loaded) return;
    var meta = authorMeta(u);
    if (mine.name === meta.name && mine.avatar === meta.avatar) return;
    var key = u.uid + '|' + meta.name + '|' + meta.avatar.length + '|' + meta.avatar.slice(-24);
    if (state.syncKey === key) return;
    state.syncKey = key;
    if (isFirebase()) {
      var db = A.db();
      if (db) db.collection('reviews').doc(mine.id).update({ name: meta.name, avatar: meta.avatar })
        .catch(function (e) { console.warn('[Shelest] Review meta sync failed', e); });
    } else {
      try {
        writeDemo(readDemo().map(function (r) { return r && r.uid === u.uid ? Object.assign({}, r, meta) : r; }));
        loadDemo();
      } catch (e) { /* ignore */ }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Рендер                                                             */
  /* ------------------------------------------------------------------ */
  function starsEl(value, size, label) {
    var row = function () {
      var r = h('span', { class: 'rv-stars__row' });
      for (var i = 0; i < 5; i++) r.appendChild(svg(STAR, 'rv-star'));
      return r;
    };
    var fill = h('span', { class: 'rv-stars__fill' }, row());
    fill.style.width = Math.max(0, Math.min(100, (value / 5) * 100)) + '%';
    return h('span', { class: 'rv-stars rv-stars--' + (size || 'sm'), role: 'img', 'aria-label': label },
      h('span', { class: 'rv-stars__base' }, row()), fill);
  }

  function leaveButton(cls, key) {
    var mine = myReview();
    return h('button', {
      type: 'button', class: cls, 'data-rv-key': key,
      onclick: onLeaveClick
    }, mine ? 'Редагувати мій відгук' : 'Залишити відгук');
  }

  function renderSummary() {
    var s = stats();
    var avgTxt = s.n ? s.avg.toFixed(1) : '—';
    var bars = h('ul', { class: 'rv-bars', 'aria-label': 'Розподіл оцінок' });
    for (var k = 5; k >= 1; k--) {
      var count = s.dist[k];
      var fill = h('span', { class: 'rv-bars__fill' });
      fill.style.width = (s.n ? (count / s.n) * 100 : 0) + '%';
      bars.appendChild(h('li', { 'aria-label': k + ' ' + starWord(k) + ': ' + count },
        h('span', { class: 'rv-bars__label', 'aria-hidden': 'true' }, String(k), svg(STAR, 'rv-bars__star')),
        h('span', { class: 'rv-bars__track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'rv-bars__count', 'aria-hidden': 'true' }, String(count))));
    }
    return h('aside', { class: 'rv-summary', 'aria-label': 'Загальна оцінка гостей' },
      h('span', { class: 'rv-eyebrow' }, 'Рейтинг гостей'),
      h('div', { class: 'rv-score' },
        h('span', { class: 'rv-score__num' }, avgTxt),
        h('span', { class: 'rv-score__of' }, '/ 5')),
      starsEl(s.avg, 'lg', s.n ? 'Середня оцінка ' + avgTxt + ' з 5' : 'Оцінок ще немає'),
      h('p', { class: 'rv-based' }, s.n ? 'на основі ' + s.n + ' ' + pluralReviewsGen(s.n) : 'Оцінок ще немає'),
      bars,
      h('div', { class: 'rv-summary__actions' },
        leaveButton('acc-btn acc-btn--lime acc-btn--block', 'leave-summary'),
        h('a', {
          class: 'rv-google', href: GOOGLE_URL, target: '_blank', rel: 'noopener noreferrer', 'data-rv-key': 'google'
        }, 'Відгуки в Google', svg(ARROW)))
    );
  }

  function renderCard(r, isNew) {
    var own = !!(state.user && r.uid === state.user.uid);
    var long = charLen(r.text) > CLAMP_LEN;
    var expanded = !!state.expanded[r.id];

    var text = h('p', { class: 'rv-card__text' + (long && !expanded ? ' is-clamped' : ''), id: 'rv-text-' + r.id });
    text.textContent = r.text;

    var li = h('li', { class: 'rv-card' + (own ? ' is-own' : '') + (isNew ? ' is-new' : ''), tabindex: '-1', 'data-rv-id': r.id },
      h('div', { class: 'rv-card__head' },
        ui.avatarEl({ name: r.name, avatar: r.avatar }, 'md'),
        h('div', { class: 'rv-card__who' },
          h('span', { class: 'rv-card__name' }, r.name),
          h('time', { class: 'rv-card__date', datetime: isoDate(r.createdAt) }, fmtDate(r.createdAt))),
        own ? h('span', { class: 'rv-badge' }, 'Ваш відгук') : null),
      starsEl(r.rating, 'sm', 'Оцінка ' + r.rating + ' з 5'),
      text,
      long ? h('button', {
        type: 'button', class: 'rv-link', 'aria-expanded': String(expanded), 'aria-controls': 'rv-text-' + r.id,
        'data-rv-key': 'more-' + r.id,
        onclick: function () { state.expanded[r.id] = !expanded; render(); }
      }, expanded ? 'Згорнути' : 'Читати повністю') : null,
      own ? h('div', { class: 'rv-card__actions' },
        h('button', { type: 'button', class: 'rv-link', 'data-rv-key': 'edit-' + r.id, onclick: function () { openForm(); } }, 'Редагувати'),
        h('button', { type: 'button', class: 'rv-link rv-link--danger', 'data-rv-key': 'del-' + r.id, onclick: function () { onDelete(r); } }, 'Видалити')
      ) : null
    );
    return li;
  }

  function renderMain() {
    var main = h('div', { class: 'rv-main' });

    if (!state.loaded) {
      var sk = h('ul', { class: 'rv-list', 'aria-busy': 'true', 'aria-label': 'Завантаження відгуків' });
      for (var i = 0; i < 4; i++) {
        sk.appendChild(h('li', { class: 'rv-card rv-card--skel', 'aria-hidden': 'true' },
          h('span', { class: 'rv-skel rv-skel--head' }), h('span', { class: 'rv-skel' }),
          h('span', { class: 'rv-skel' }), h('span', { class: 'rv-skel rv-skel--short' })));
      }
      main.appendChild(sk);
      return main;
    }

    if (state.error) {
      main.appendChild(h('div', { class: 'rv-empty rv-empty--error', role: 'status' },
        svg(LEAF, 'rv-empty__icon'),
        h('p', { class: 'rv-empty__title' }, state.error),
        h('a', { class: 'acc-btn acc-btn--ghost', href: GOOGLE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Відгуки в Google', svg(ARROW))));
      return main;
    }

    var n = state.reviews.length;
    if (!n) {
      main.appendChild(h('div', { class: 'rv-empty' },
        svg(LEAF, 'rv-empty__icon'),
        h('p', { class: 'rv-empty__title' }, 'Поки що відгуків немає — станьте першим, хто поділиться враженнями'),
        h('p', { class: 'rv-empty__sub' }, 'Розкажіть, що запам’яталося найбільше: смак, атмосфера чи сервіс.'),
        leaveButton('acc-btn acc-btn--primary', 'leave-empty')));
      return main;
    }

    main.appendChild(h('div', { class: 'rv-toolbar' },
      h('span', { class: 'rv-eyebrow' }, 'Відгуки гостей'),
      h('span', { class: 'rv-toolbar__meta' }, n + ' ' + pluralReviews(n) + ' · спочатку нові')));

    var visible = Math.min(state.visible, n);
    var list = h('ul', { class: 'rv-list' });
    state.reviews.slice(0, visible).forEach(function (r, idx) {
      list.appendChild(renderCard(r, animateFrom >= 0 && idx >= animateFrom));
    });
    main.appendChild(list);

    if (n > visible) {
      main.appendChild(h('div', { class: 'rv-more' },
        h('button', {
          type: 'button', class: 'acc-btn acc-btn--ghost', 'data-rv-key': 'show-more',
          onclick: function () {
            var from = state.visible;
            state.visible += PAGE;
            animateFrom = from;
            render();
            var card = root.querySelectorAll('.rv-card')[from];
            if (card) card.focus({ preventScroll: false });
          }
        }, 'Показати ще', h('span', { class: 'rv-more__count' }, '(' + (n - visible) + ')'))));
    }
    return main;
  }

  var animateFrom = -1;
  function render() {
    if (!root) return;
    var active = document.activeElement;
    var focusKey = active && root.contains(active) ? active.getAttribute('data-rv-key') : null;

    var wrap = h('div', { class: 'rv-wrap' + (firstPaint && state.loaded ? ' rv-animate' : '') });
    wrap.appendChild(renderSummary());
    wrap.appendChild(renderMain());
    root.replaceChildren(wrap);
    if (state.loaded) firstPaint = false;
    animateFrom = -1;

    if (focusKey) {
      var el = root.querySelector('[data-rv-key="' + focusKey + '"]');
      if (el) el.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Дії                                                                */
  /* ------------------------------------------------------------------ */
  function onLeaveClick() {
    var u = A.user;
    var go = function () {
      if (!state.loaded) { ui.toast('Зачекайте, відгуки ще завантажуються…'); return; }
      if (state.error && isFirebase()) { ui.toast('Відгуки тимчасово недоступні.'); return; }
      openForm();
    };
    if (u) { go(); return; }
    A.signIn().then(function (user) {
      if (!user) return;
      state.user = user;
      // відгуки могли змінитися після входу — даємо UI оновитися
      setTimeout(go, 60);
    });
  }

  function onDelete(r) {
    if (!window.confirm('Видалити ваш відгук? Цю дію не можна скасувати.')) return;
    deleteReview(r).then(function () {
      ui.toast('Відгук видалено');
    }).catch(function (e) {
      console.error('[Shelest] delete review', e);
      ui.toast('Не вдалося видалити відгук. Спробуйте ще раз.');
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Форма відгуку (модальне вікно)                                     */
  /* ------------------------------------------------------------------ */
  var form = null;
  function buildForm() {
    var layer = ui.createLayer({ kind: 'modal', labelledBy: 'rvFormTitle', panelClass: 'rv-modal' });
    var rating = 0;

    var title = h('h2', { class: 'rv-form__title', id: 'rvFormTitle' }, 'Залишити відгук');
    var author = h('div', { class: 'rv-form__author' });
    var hint = h('span', { class: 'rv-picker__label', 'aria-hidden': 'true' });
    var stars = [1, 2, 3, 4, 5].map(function (v) {
      return h('button', {
        type: 'button', class: 'rv-picker__star', role: 'radio', 'aria-checked': 'false',
        'aria-label': v + ' ' + starWord(v) + ' — ' + LABELS[v], tabindex: '-1', 'data-v': String(v)
      }, svg(STAR, 'rv-picker__svg'));
    });
    var picker = h('div', { class: 'rv-picker', role: 'radiogroup', 'aria-labelledby': 'rvRateLbl', 'aria-required': 'true' }, stars, hint);
    var ta = h('textarea', {
      class: 'acc-input rv-form__text', id: 'rvText', rows: '5', maxlength: String(MAX_LEN),
      placeholder: 'Що вам сподобалося? Які страви порадите?', 'aria-describedby': 'rvCounter rvHint', required: true
    });
    var counter = h('span', { class: 'rv-counter', id: 'rvCounter', 'aria-live': 'polite' });
    var err = h('p', { class: 'acc-error', role: 'alert' });
    var submit = h('button', { type: 'submit', class: 'acc-btn acc-btn--primary' }, 'Надіслати');
    var cancel = h('button', { type: 'button', class: 'acc-btn acc-btn--ghost', onclick: function () { layer.close('cancel'); } }, 'Скасувати');

    function paint(v) {
      stars.forEach(function (b, i) { b.classList.toggle('is-on', i < v); });
      hint.textContent = v ? LABELS[v] : 'Оберіть оцінку';
      hint.classList.toggle('is-empty', !v);
    }
    function setRating(v, focus) {
      rating = v;
      stars.forEach(function (b, i) {
        var checked = i + 1 === v;
        b.setAttribute('aria-checked', String(checked));
        b.tabIndex = (checked || (!v && i === 0)) ? 0 : -1;
      });
      paint(v);
      if (focus && stars[v - 1]) stars[v - 1].focus();
      validate();
    }
    function validate() {
      var len = charLen(ta.value.trim());
      var raw = charLen(ta.value);
      counter.textContent = raw + ' / ' + MAX_LEN;
      counter.classList.toggle('is-warn', raw > MAX_LEN - 40);
      var ok = rating >= 1 && len >= MIN_LEN && raw <= MAX_LEN;
      submit.disabled = !ok;
      return ok;
    }

    stars.forEach(function (b, i) {
      b.addEventListener('mouseenter', function () { paint(i + 1); });
      b.addEventListener('focus', function () { paint(rating || 0); });
      b.addEventListener('click', function () { setRating(i + 1, false); err.textContent = ''; });
      b.addEventListener('keydown', function (e) {
        var k = e.key, v = rating || 0;
        if (k === 'ArrowRight' || k === 'ArrowUp') { e.preventDefault(); setRating(Math.min(5, v + 1), true); }
        else if (k === 'ArrowLeft' || k === 'ArrowDown') { e.preventDefault(); setRating(Math.max(1, v - 1), true); }
        else if (k === 'Home') { e.preventDefault(); setRating(1, true); }
        else if (k === 'End') { e.preventDefault(); setRating(5, true); }
      });
    });
    picker.addEventListener('mouseleave', function () { paint(rating); });
    ta.addEventListener('input', function () { validate(); err.textContent = ''; });

    var formEl = h('form', { class: 'rv-form', novalidate: true },
      h('div', { class: 'rv-form__group' },
        h('span', { class: 'acc-label', id: 'rvRateLbl' }, 'Ваша оцінка'),
        picker),
      h('div', { class: 'rv-form__group' },
        h('div', { class: 'rv-form__row' },
          h('label', { class: 'acc-label', for: 'rvText' }, 'Відгук'),
          counter),
        ta,
        h('p', { class: 'rv-form__hint', id: 'rvHint' }, 'Від ' + MIN_LEN + ' до ' + MAX_LEN + ' символів. Відгук буде видно всім відвідувачам сайту.')),
      err,
      h('div', { class: 'rv-form__foot' }, cancel, submit)
    );

    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!rating) { err.textContent = 'Оберіть оцінку від 1 до 5 зірок.'; stars[0].focus(); return; }
      var text = cleanText(ta.value);
      if (charLen(text) < MIN_LEN) { err.textContent = 'Напишіть, будь ласка, хоча б ' + MIN_LEN + ' символів.'; ta.focus(); return; }
      if (charLen(text) > MAX_LEN) { err.textContent = 'Відгук задовгий — максимум ' + MAX_LEN + ' символів.'; ta.focus(); return; }
      if (!A.user) { layer.close('auth'); A.signIn(); return; }
      var wasEdit = !!myReview();
      submit.disabled = true;
      submit.classList.add('is-loading');
      submit.textContent = 'Надсилаю…';
      saveReview(rating, text).then(function () {
        layer.close('saved');
        ui.toast(wasEdit ? 'Відгук оновлено' : 'Дякуємо! Ваш відгук опубліковано');
        state.visible = Math.max(state.visible, PAGE);
      }).catch(function (ex) {
        console.error('[Shelest] save review', ex);
        err.textContent = 'Не вдалося надіслати відгук. Перевірте з’єднання та спробуйте ще раз.';
      }).then(function () {
        submit.classList.remove('is-loading');
        submit.textContent = 'Надіслати';
        validate();
      });
    });

    layer.panel.appendChild(h('div', { class: 'rv-form__inner' },
      h('header', { class: 'rv-form__head' },
        h('div', null,
          h('span', { class: 'acc-eyebrow' }, 'Ваші враження'),
          title),
        h('button', { type: 'button', class: 'acc-close', 'aria-label': 'Закрити', onclick: function () { layer.close('x'); } }, svg(CLOSE, 'acc-ico'))),
      author,
      formEl));

    function open() {
      var u = A.user;
      if (!u) return;
      var mine = myReview();
      title.textContent = mine ? 'Редагувати відгук' : 'Залишити відгук';
      author.textContent = '';
      author.appendChild(ui.avatarEl(u, 'sm'));
      author.appendChild(h('span', null, 'Публікується від імені ', h('strong', null, authorMeta(u).name)));
      ta.value = mine ? mine.text : '';
      err.textContent = '';
      submit.textContent = 'Надіслати';
      setRating(mine ? mine.rating : 0, false);
      layer.open(function () { return rating ? stars[rating - 1] : stars[0]; });
    }
    return { open: open, layer: layer };
  }

  function openForm() {
    if (!A.user) { onLeaveClick(); return; }
    if (!form) form = buildForm();
    form.open();
  }

  /* ------------------------------------------------------------------ */
  /*  Ініціалізація                                                      */
  /* ------------------------------------------------------------------ */
  function init() {
    if (started) return Promise.resolve();
    root = document.getElementById('reviewsRoot');
    if (!root) return Promise.resolve();
    A = window.ShelestAuth;
    if (!A || !A.ui) {
      console.warn('[Shelest] ShelestAuth не знайдено — відгуки вимкнено.');
      return Promise.resolve();
    }
    started = true;
    ui = A.ui;
    h = ui.h;
    root.classList.add('rv-root');
    state.user = A.user;
    render(); // скелетон

    var authReady = A.ready ? Promise.resolve() : Promise.resolve(A.init()).catch(function () {});
    return authReady.then(function () {
      A.onChange(function (u) {
        state.user = u;
        syncAuthorMeta();
        render();
      });
      try { listen(); }
      catch (e) {
        console.error('[Shelest] Reviews init', e);
        state.loaded = true;
        state.error = 'Відгуки тимчасово недоступні. Спробуйте пізніше.';
        render();
      }
    });
  }

  window.ShelestReviews = { init: init, refresh: function () { render(); } };
})();
