/* =========================================================================
   Shelest — вхід через Google та профіль гостя
   -------------------------------------------------------------------------
   Два режими роботи:
   • firebase — коли в js/config.js заповнено SHELEST_CONFIG.firebase:
                справжній вхід через Google, профілі у Firestore.
   • demo     — коли ключів ще немає: вхід у демо-режимі, дані зберігаються
                лише в localStorage цього браузера.
   Публічний API: window.ShelestAuth (див. внизу файлу).
   ========================================================================= */
(function () {
  'use strict';

  var CFG = window.SHELEST_CONFIG || {};
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.2/';
  var SDK_FILES = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];
  var LS_USERS = 'shelest:demo:users';
  var LS_SESSION = 'shelest:demo:session';
  var MAX_AVATAR_CHARS = 400000;

  /* ------------------------------------------------------------------ */
  /*  Іконки (статичні, довірені рядки)                                  */
  /* ------------------------------------------------------------------ */
  var ICONS = {
    google:
      '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">' +
      '<path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>' +
      '<path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>' +
      '<path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>' +
      '<path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>' +
      '</svg>',
    close:
      '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>',
    camera:
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.6A1 1 0 0 1 10.1 4h3.8a1 1 0 0 1 .8.4L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12.5" r="3.3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    logout:
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M10 16l-4-4 4-4M6 12h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  /* ------------------------------------------------------------------ */
  /*  DOM-хелпери (користувацький текст — лише через textContent)        */
  /* ------------------------------------------------------------------ */
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v; // ЛИШЕ для статичних іконок
        else if (k === 'value') el.value = v;
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  function icon(name, cls) {
    return h('span', { class: 'acc-ico' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true', html: ICONS[name] || name });
  }

  function isSafeImage(src) {
    return typeof src === 'string' && src.length <= MAX_AVATAR_CHARS &&
      (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(src) || /^https:\/\/[^\s"'<>]+$/i.test(src));
  }
  function firstChar(s) { var a = Array.from(s || ''); return a.length ? a[0] : ''; }
  function initials(name, email) {
    var src = String(name || '').trim() || String(email || '').split('@')[0] || '';
    var parts = src.split(/\s+/).filter(Boolean);
    var res = (firstChar(parts[0]) + firstChar(parts[1])).toUpperCase();
    return res || '•';
  }
  function firstName(u) {
    if (!u) return '';
    var n = String(u.name || '').trim().split(/\s+/)[0];
    return n || String(u.email || '').split('@')[0] || 'Гість';
  }
  function avatarEl(user, size) {
    var wrap = h('span', { class: 'acc-avatar acc-avatar--' + (size || 'md'), 'aria-hidden': 'true' });
    var fallback = function () {
      wrap.textContent = initials(user && user.name, user && user.email);
      wrap.classList.add('is-initials');
    };
    if (user && isSafeImage(user.avatar)) {
      var img = h('img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', fallback, { once: true });
      img.src = user.avatar;
      wrap.appendChild(img);
    } else fallback();
    return wrap;
  }

  /* ------------------------------------------------------------------ */
  /*  Тости                                                              */
  /* ------------------------------------------------------------------ */
  var toastBox = null;
  function toast(msg) {
    if (window.ShelestUI && typeof window.ShelestUI.toast === 'function') {
      try { return window.ShelestUI.toast(msg); } catch (e) { /* fall through */ }
    }
    if (!toastBox || !toastBox.isConnected) {
      toastBox = h('div', { class: 'acc-toasts', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(toastBox);
    }
    var t = h('div', { class: 'acc-toast' }, h('span', { class: 'acc-toast__dot', 'aria-hidden': 'true' }), h('span', null, msg));
    toastBox.appendChild(t);
    requestAnimationFrame(function () { requestAnimationFrame(function () { t.classList.add('is-in'); }); });
    setTimeout(function () {
      t.classList.remove('is-in');
      setTimeout(function () { t.remove(); }, 450);
    }, 3400);
  }

  /* ------------------------------------------------------------------ */
  /*  Шари (drawer / modal): фокус-пастка, Esc, блокування прокрутки     */
  /* ------------------------------------------------------------------ */
  var layers = [];
  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  function focusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), function (el) {
      return el.getClientRects().length > 0 && !el.closest('[hidden]');
    });
  }
  function syncLock() {
    document.documentElement.classList.toggle('acc-lock', layers.length > 0);
  }
  document.addEventListener('keydown', function (e) {
    var top = layers[layers.length - 1];
    if (!top) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      e.stopImmediatePropagation();
      top.close('esc');
    } else if (e.key === 'Tab') {
      var f = focusables(top.panel);
      if (!f.length) { e.preventDefault(); top.panel.focus(); return; }
      var first = f[0], last = f[f.length - 1];
      var active = document.activeElement;
      if (!top.panel.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (active === first || active === top.panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }
  }, true);

  function createLayer(opts) {
    opts = opts || {};
    var kind = opts.kind === 'drawer' ? 'drawer' : 'modal';
    var root = h('div', { class: 'acc-layer acc-layer--' + kind + (opts.className ? ' ' + opts.className : ''), hidden: true });
    var backdrop = h('div', { class: 'acc-backdrop', 'aria-hidden': 'true' });
    var panel = h('div', {
      class: 'acc-panel acc-panel--' + kind + (opts.panelClass ? ' ' + opts.panelClass : ''),
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': opts.labelledBy || null, tabindex: '-1'
    });
    root.appendChild(backdrop);
    root.appendChild(panel);

    var open = false, lastFocus = null, hideTimer = null;
    var api = {
      root: root,
      panel: panel,
      get isOpen() { return open; },
      open: function (focusTarget) {
        if (open) return;
        if (!root.isConnected) document.body.appendChild(root);
        clearTimeout(hideTimer);
        open = true;
        lastFocus = document.activeElement;
        root.hidden = false;
        void root.offsetWidth; // запуск CSS-переходу
        root.classList.add('is-open');
        layers.push(api);
        syncLock();
        setTimeout(function () {
          if (!open) return;
          var t = typeof focusTarget === 'function' ? focusTarget() : focusTarget;
          (t || focusables(panel)[0] || panel).focus({ preventScroll: true });
        }, 80);
      },
      close: function (reason) {
        if (!open) return;
        open = false;
        var i = layers.indexOf(api);
        if (i > -1) layers.splice(i, 1);
        syncLock();
        root.classList.remove('is-open');
        hideTimer = setTimeout(function () { root.hidden = true; }, 520);
        if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
          try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        }
        if (typeof opts.onClose === 'function') opts.onClose(reason);
      }
    };
    backdrop.addEventListener('click', function () { api.close('backdrop'); });
    return api;
  }

  /* ------------------------------------------------------------------ */
  /*  Сховище демо-режиму                                                */
  /* ------------------------------------------------------------------ */
  function lsGet(key, fallback) {
    try { var v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  }
  function lsSet(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function lsDel(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
  function demoUsers() { var u = lsGet(LS_USERS, {}); return u && typeof u === 'object' ? u : {}; }
  function randomId() {
    if (window.crypto && crypto.getRandomValues) {
      var a = new Uint32Array(3); crypto.getRandomValues(a);
      return Array.prototype.map.call(a, function (n) { return n.toString(36); }).join('');
    }
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  /* ------------------------------------------------------------------ */
  /*  Стан                                                               */
  /* ------------------------------------------------------------------ */
  var state = {
    mode: CFG.firebase ? 'firebase' : 'demo',
    ready: false,
    user: null,
    fb: null,        // { fb, auth, db }
    fbError: null,
    listeners: []
  };

  function cleanUser(u) {
    if (!u) return null;
    return {
      uid: String(u.uid || ''),
      email: String(u.email || ''),
      name: String(u.name || ''),
      avatar: isSafeImage(u.avatar) ? u.avatar : '',
      phone: String(u.phone || ''),
      address: String(u.address || '')
    };
  }
  function publicUser() { return state.user ? cleanUser(state.user) : null; }

  function subscribe(fn) {
    state.listeners.push(fn);
    return function () {
      var i = state.listeners.indexOf(fn);
      if (i > -1) state.listeners.splice(i, 1);
    };
  }
  function emit() {
    renderSlot();
    if (!state.user && drawer && drawer.layer.isOpen) drawer.layer.close('signout');
    var u = publicUser();
    state.listeners.slice().forEach(function (fn) {
      try { fn(u ? cleanUser(u) : null); } catch (e) { console.error('[Shelest] onChange handler error', e); }
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Firebase                                                           */
  /* ------------------------------------------------------------------ */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]');
      if (existing && existing.dataset.loaded === '1') return resolve();
      var s = existing || document.createElement('script');
      s.addEventListener('load', function () { s.dataset.loaded = '1'; resolve(); }, { once: true });
      s.addEventListener('error', function () { reject(new Error('Не вдалося завантажити ' + src)); }, { once: true });
      if (!existing) { s.src = src; s.async = false; document.head.appendChild(s); }
    });
  }
  function loadSdk() {
    var fb = window.firebase;
    if (fb && fb.auth && fb.firestore) return Promise.resolve();
    return SDK_FILES.reduce(function (p, file) {
      return p.then(function () { return loadScript(SDK_BASE + file); });
    }, Promise.resolve());
  }

  var authSeq = 0;
  function initFirebase() {
    return loadSdk().then(function () {
      var fb = window.firebase;
      var app = fb.apps && fb.apps.length ? fb.app() : fb.initializeApp(CFG.firebase);
      var auth = fb.auth(app);
      auth.languageCode = 'uk';
      var db = fb.firestore(app);
      state.fb = { fb: fb, auth: auth, db: db };

      auth.getRedirectResult().catch(handleAuthError);

      return new Promise(function (resolve) {
        var first = true;
        auth.onAuthStateChanged(function (fbUser) {
          var seq = ++authSeq;
          var job = fbUser ? loadFirebaseProfile(fbUser) : Promise.resolve(null);
          job.catch(function (err) {
            console.warn('[Shelest] Не вдалося прочитати профіль із Firestore', err);
            return fbUser ? baseFromFirebase(fbUser) : null;
          }).then(function (u) {
            if (seq !== authSeq) return; // застарілий результат
            state.user = u;
            if (first) { first = false; resolve(); } else emit();
          });
        });
      });
    });
  }
  function baseFromFirebase(fbUser) {
    return {
      uid: fbUser.uid,
      email: fbUser.email || '',
      name: fbUser.displayName || '',
      avatar: fbUser.photoURL || '',
      phone: '',
      address: ''
    };
  }
  function loadFirebaseProfile(fbUser) {
    var fb = state.fb.fb;
    var ref = state.fb.db.collection('profiles').doc(fbUser.uid);
    var base = baseFromFirebase(fbUser);
    return ref.get().then(function (snap) {
      if (!snap.exists) {
        // перший вхід — заповнюємо ім'я та фото з Google
        return ref.set({
          name: base.name, avatar: base.avatar, phone: '', address: '', email: base.email,
          updatedAt: fb.firestore.FieldValue.serverTimestamp()
        }).catch(function (e) { console.warn('[Shelest] Профіль не створено', e); })
          .then(function () { return base; });
      }
      var d = snap.data() || {};
      return {
        uid: fbUser.uid,
        email: base.email || d.email || '',
        name: d.name || base.name,
        avatar: Object.prototype.hasOwnProperty.call(d, 'avatar') ? (d.avatar || '') : base.avatar,
        phone: d.phone || '',
        address: d.address || ''
      };
    });
  }
  function handleAuthError(err) {
    var code = (err && err.code) || '';
    if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return;
    console.error('[Shelest] Auth error', err);
    if (code === 'auth/unauthorized-domain') toast('Цей домен ще не додано до Firebase → Authentication → Authorized domains.');
    else if (code === 'auth/network-request-failed') toast('Немає з’єднання з мережею. Спробуйте ще раз.');
    else if (code === 'auth/operation-not-allowed') toast('Вхід через Google ще не ввімкнено у Firebase.');
    else toast('Не вдалося увійти. Спробуйте ще раз.');
  }
  function waitForUser(uid) {
    if (state.user && state.user.uid === uid) return Promise.resolve(publicUser());
    return new Promise(function (resolve) {
      var off = subscribe(function (u) {
        if (u && u.uid === uid) { clearTimeout(timer); off(); resolve(publicUser()); }
      });
      var timer = setTimeout(function () { off(); resolve(publicUser()); }, 12000);
    });
  }
  function signInFirebase() {
    if (!state.fb) {
      toast('Сервіс входу тимчасово недоступний. Спробуйте пізніше.');
      return Promise.resolve(null);
    }
    var fb = state.fb.fb, auth = state.fb.auth;
    var provider = new fb.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return auth.signInWithPopup(provider).then(function (res) {
      return waitForUser(res.user.uid).then(function (u) {
        if (u) toast('Вітаємо, ' + firstName(u) + '!');
        return u;
      });
    }).catch(function (err) {
      var code = (err && err.code) || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-environment') {
        return auth.signInWithRedirect(provider).then(function () { return null; }, function (e) { handleAuthError(e); return null; });
      }
      handleAuthError(err);
      return null;
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Демо-режим                                                         */
  /* ------------------------------------------------------------------ */
  function loadDemoSession() {
    var uid = lsGet(LS_SESSION, null);
    var users = demoUsers();
    state.user = uid && users[uid] ? cleanUser(users[uid]) : null;
  }
  function initDemo() {
    loadDemoSession();
    window.addEventListener('storage', function (e) {
      if (e.key === LS_SESSION || e.key === LS_USERS) { loadDemoSession(); emit(); }
    });
    return Promise.resolve();
  }

  var demo = null;
  var demoPending = null; // { promise, resolve, result }
  function buildDemoDialog() {
    var layer = createLayer({
      kind: 'modal', labelledBy: 'accDemoTitle', panelClass: 'acc-demo',
      onClose: function () {
        if (demoPending) { var p = demoPending; demoPending = null; p.resolve(p.result || null); }
      }
    });
    var nameIn = h('input', { class: 'acc-input', id: 'accDemoName', type: 'text', autocomplete: 'name', maxlength: '60', placeholder: 'Як до вас звертатися?', required: true });
    var mailIn = h('input', { class: 'acc-input', id: 'accDemoEmail', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '120', placeholder: 'you@example.com', required: true });
    var err = h('p', { class: 'acc-error', id: 'accDemoErr', role: 'alert' });
    var form = h('form', { class: 'acc-demo__form', novalidate: true },
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accDemoName' }, 'Ім’я'), nameIn),
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accDemoEmail' }, 'Email'), mailIn),
      err,
      h('button', { type: 'submit', class: 'acc-btn acc-btn--primary acc-btn--block' }, 'Увійти (демо)')
    );
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = nameIn.value.trim().replace(/\s+/g, ' ');
      var email = mailIn.value.trim().toLowerCase();
      nameIn.classList.remove('is-invalid'); mailIn.classList.remove('is-invalid');
      if (name.length < 2) { err.textContent = 'Вкажіть ім’я (щонайменше 2 символи).'; nameIn.classList.add('is-invalid'); nameIn.focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Перевірте адресу електронної пошти.'; mailIn.classList.add('is-invalid'); mailIn.focus(); return; }
      err.textContent = '';
      var users = demoUsers();
      var found = null;
      Object.keys(users).some(function (k) { if (users[k] && users[k].email === email) { found = users[k]; return true; } return false; });
      if (!found) {
        found = { uid: 'demo-' + randomId(), email: email, name: name, avatar: '', phone: '', address: '' };
        users[found.uid] = found;
      }
      try { lsSet(LS_USERS, users); lsSet(LS_SESSION, found.uid); }
      catch (ex) { err.textContent = 'Браузер не дозволяє зберегти дані (localStorage).'; return; }
      state.user = cleanUser(found);
      if (demoPending) demoPending.result = publicUser();
      layer.close('submit');
      emit();
      toast('Вітаємо, ' + firstName(state.user) + '!');
    });

    layer.panel.appendChild(h('div', { class: 'acc-demo__inner' },
      h('button', { type: 'button', class: 'acc-close acc-demo__close', 'aria-label': 'Закрити', onclick: function () { layer.close('x'); } }, icon('close')),
      h('span', { class: 'acc-badge' }, 'Демо-режим'),
      h('h2', { class: 'acc-demo__title', id: 'accDemoTitle' }, 'Вхід до Shelest'),
      h('p', { class: 'acc-demo__lead' },
        'Справжній вхід через Google запрацює, щойно власник сайту додасть ключі Firebase у файл ',
        h('code', null, 'js/config.js'),
        '. А поки що ви можете спробувати всі можливості кабінету — дані збережуться лише в цьому браузері.'),
      form,
      h('p', { class: 'acc-demo__note' }, 'Пароль не потрібен. Нічого не надсилається на сервер.')
    ));
    return { layer: layer, nameIn: nameIn, mailIn: mailIn, err: err };
  }
  function signInDemo() {
    if (demoPending) return demoPending.promise;
    if (!demo) demo = buildDemoDialog();
    var resolveFn;
    var promise = new Promise(function (r) { resolveFn = r; });
    demoPending = { promise: promise, resolve: resolveFn, result: null };
    demo.err.textContent = '';
    demo.nameIn.classList.remove('is-invalid');
    demo.mailIn.classList.remove('is-invalid');
    demo.layer.open(demo.nameIn);
    return promise;
  }

  /* ------------------------------------------------------------------ */
  /*  Телефон                                                            */
  /* ------------------------------------------------------------------ */
  function normalizePhone(raw) {
    var v = String(raw || '').trim();
    if (!v) return { ok: true, value: '' };
    var d = v.replace(/\D/g, '');
    if (d.length === 10 && d[0] === '0') d = '38' + d;
    else if (d.length === 11 && d.indexOf('80') === 0) d = '3' + d;
    else if (d.length === 9 && v[0] !== '+') d = '380' + d;
    if (d.length === 12 && d.indexOf('380') === 0) {
      return { ok: true, value: '+380 ' + d.slice(3, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8, 10) + ' ' + d.slice(10, 12) };
    }
    // інші країни: +XXXXXXXX (8–15 цифр)
    if (v[0] === '+' && d.indexOf('380') !== 0 && d.length >= 8 && d.length <= 15) return { ok: true, value: '+' + d };
    return { ok: false, value: v };
  }

  /* ------------------------------------------------------------------ */
  /*  Аватар: обрізка по центру → 256×256 JPEG                           */
  /* ------------------------------------------------------------------ */
  function resizeImage(file, size) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, hgt = img.naturalHeight, s = Math.min(w, hgt);
          if (!s) throw new Error('empty image');
          var c = document.createElement('canvas');
          c.width = c.height = size;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, size, size);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, (w - s) / 2, (hgt - s) / 2, s, s, 0, 0, size, size);
          resolve(c.toDataURL('image/jpeg', 0.85));
        } catch (e) { reject(e); }
        finally { URL.revokeObjectURL(url); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
      img.src = url;
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Профіль (drawer)                                                   */
  /* ------------------------------------------------------------------ */
  var drawer = null;
  function buildDrawer() {
    var layer = createLayer({ kind: 'drawer', labelledBy: 'accDrawerTitle', panelClass: 'acc-drawer' });
    var pendingAvatar = '';

    var avatarBox = h('div', { class: 'acc-hero__avatar' });
    var heroName = h('p', { class: 'acc-hero__name' });
    var heroMail = h('p', { class: 'acc-hero__mail' });
    var fileIn = h('input', { type: 'file', accept: 'image/*', class: 'acc-sr', id: 'accAvatarFile' });
    var removeBtn = h('button', { type: 'button', class: 'acc-hero__remove' }, 'Прибрати фото');

    var nameIn = h('input', { class: 'acc-input', id: 'accName', type: 'text', autocomplete: 'name', maxlength: '60', required: true, 'aria-describedby': 'accNameErr' });
    var nameErr = h('p', { class: 'acc-error', id: 'accNameErr' });
    var phoneIn = h('input', { class: 'acc-input', id: 'accPhone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: '20', placeholder: '+380 __ ___ __ __', 'aria-describedby': 'accPhoneErr' });
    var phoneErr = h('p', { class: 'acc-error', id: 'accPhoneErr' });
    var addrIn = h('textarea', { class: 'acc-input', id: 'accAddress', rows: '3', autocomplete: 'street-address', maxlength: '200', placeholder: 'Місто, вулиця, будинок, квартира' });
    var mailIn = h('input', { class: 'acc-input', id: 'accEmail', type: 'email', readonly: true, tabindex: '-1', 'aria-readonly': 'true' });
    var saveBtn = h('button', { type: 'submit', form: 'accForm', class: 'acc-btn acc-btn--primary' }, icon('check'), h('span', null, 'Зберегти'));
    var outBtn = h('button', { type: 'button', class: 'acc-btn acc-btn--ghost' }, icon('logout'), h('span', null, 'Вийти'));

    function paintAvatar() {
      var u = state.user || {};
      avatarBox.textContent = '';
      avatarBox.appendChild(avatarEl({ name: nameIn.value || u.name, email: u.email, avatar: pendingAvatar }, 'xl'));
      removeBtn.hidden = !pendingAvatar;
    }
    function clearErrors() {
      nameErr.textContent = ''; phoneErr.textContent = '';
      nameIn.classList.remove('is-invalid'); phoneIn.classList.remove('is-invalid');
      nameIn.removeAttribute('aria-invalid'); phoneIn.removeAttribute('aria-invalid');
    }
    function fill() {
      var u = state.user;
      if (!u) return;
      nameIn.value = u.name || '';
      phoneIn.value = u.phone || '';
      addrIn.value = u.address || '';
      mailIn.value = u.email || '';
      pendingAvatar = u.avatar || '';
      heroName.textContent = u.name || firstName(u);
      heroMail.textContent = u.email || '';
      demoNote.hidden = state.mode !== 'demo';
      clearErrors();
      paintAvatar();
    }

    fileIn.addEventListener('change', function () {
      var f = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) { toast('Оберіть файл зображення.'); return; }
      if (f.size > 15 * 1024 * 1024) { toast('Файл завеликий — максимум 15 МБ.'); return; }
      resizeImage(f, 256).then(function (dataUrl) {
        pendingAvatar = dataUrl;
        paintAvatar();
        toast('Фото оновлено — не забудьте зберегти.');
      }).catch(function () { toast('Не вдалося обробити зображення. Спробуйте JPG або PNG.'); });
    });
    removeBtn.addEventListener('click', function () { pendingAvatar = ''; paintAvatar(); });
    nameIn.addEventListener('input', function () { if (!pendingAvatar) paintAvatar(); });
    phoneIn.addEventListener('blur', function () {
      var r = normalizePhone(phoneIn.value);
      if (r.ok) { phoneIn.value = r.value; phoneErr.textContent = ''; phoneIn.classList.remove('is-invalid'); phoneIn.removeAttribute('aria-invalid'); }
    });
    phoneIn.addEventListener('input', function () {
      phoneIn.value = phoneIn.value.replace(/[^\d+\s()-]/g, '');
    });

    var form = h('form', { class: 'acc-form', id: 'accForm', novalidate: true },
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accName' }, 'Ім’я'), nameIn, nameErr),
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accPhone' }, 'Телефон'), phoneIn, phoneErr),
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accAddress' }, 'Адреса'), addrIn),
      h('div', { class: 'acc-field' }, h('label', { class: 'acc-label', for: 'accEmail' }, 'Email'), mailIn)
    );
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearErrors();
      var name = nameIn.value.trim().replace(/\s+/g, ' ');
      var phone = normalizePhone(phoneIn.value);
      if (name.length < 2) {
        nameErr.textContent = 'Вкажіть ім’я (щонайменше 2 символи).';
        nameIn.classList.add('is-invalid'); nameIn.setAttribute('aria-invalid', 'true'); nameIn.focus();
        return;
      }
      if (!phone.ok) {
        phoneErr.textContent = 'Вкажіть номер у форматі +380 XX XXX XX XX.';
        phoneIn.classList.add('is-invalid'); phoneIn.setAttribute('aria-invalid', 'true'); phoneIn.focus();
        return;
      }
      phoneIn.value = phone.value;
      saveBtn.disabled = true;
      saveBtn.classList.add('is-loading');
      saveProfile({ name: name, phone: phone.value, address: addrIn.value.trim(), avatar: pendingAvatar })
        .then(function () {
          toast('Профіль збережено');
          layer.close('saved');
        })
        .catch(function (err) {
          console.error('[Shelest] saveProfile', err);
          toast(err && err.name === 'QuotaExceededError'
            ? 'Не вдалося зберегти: у браузері замало місця.'
            : 'Не вдалося зберегти. Перевірте з’єднання та спробуйте ще раз.');
        })
        .then(function () { saveBtn.disabled = false; saveBtn.classList.remove('is-loading'); });
    });
    outBtn.addEventListener('click', function () { signOut(); });

    var demoNote = h('p', { class: 'acc-drawer__demo' },
      h('span', { class: 'acc-badge acc-badge--sm' }, 'Демо-режим'),
      ' Дані зберігаються лише в цьому браузері.');

    layer.panel.appendChild(h('header', { class: 'acc-drawer__head' },
      h('div', null,
        h('span', { class: 'acc-eyebrow' }, 'Особистий кабінет'),
        h('h2', { class: 'acc-drawer__title', id: 'accDrawerTitle' }, 'Мій профіль')),
      h('button', { type: 'button', class: 'acc-close', 'aria-label': 'Закрити профіль', onclick: function () { layer.close('x'); } }, icon('close'))
    ));
    layer.panel.appendChild(h('div', { class: 'acc-drawer__body' },
      h('section', { class: 'acc-hero', 'aria-label': 'Фото профілю' },
        avatarBox,
        h('div', { class: 'acc-hero__meta' },
          heroName, heroMail,
          h('div', { class: 'acc-hero__actions' },
            h('label', { class: 'acc-btn acc-btn--lime acc-btn--sm acc-file', for: 'accAvatarFile' }, icon('camera'), h('span', null, 'Змінити фото'), fileIn),
            removeBtn))
      ),
      demoNote,
      form,
      h('p', { class: 'acc-drawer__privacy' }, 'Ми використовуємо ці дані лише для зв’язку щодо ваших замовлень і бронювань.')
    ));
    layer.panel.appendChild(h('footer', { class: 'acc-drawer__foot' }, saveBtn, outBtn));

    return { layer: layer, fill: fill, nameIn: nameIn };
  }

  function openProfile() {
    if (!state.user) {
      return signIn().then(function (u) { if (u) openProfile(); return u; });
    }
    if (!drawer) drawer = buildDrawer();
    drawer.fill();
    drawer.layer.open(drawer.nameIn);
    return Promise.resolve(publicUser());
  }

  /* ------------------------------------------------------------------ */
  /*  Кнопка в шапці (#authSlot)                                         */
  /* ------------------------------------------------------------------ */
  function renderSlot() {
    var slot = document.getElementById('authSlot');
    if (!slot) return;
    var hadFocus = slot.contains(document.activeElement);
    slot.classList.add('acc-slot');
    slot.textContent = '';
    if (!state.ready) {
      slot.appendChild(h('span', { class: 'acc-slot__skel', 'aria-hidden': 'true' }));
      return;
    }
    var u = state.user;
    if (hadFocus) setTimeout(function () { var b = slot.querySelector('button'); if (b && !layers.length) b.focus({ preventScroll: true }); }, 0);
    if (!u) {
      slot.appendChild(h('button', {
        type: 'button', class: 'acc-signin', 'aria-label': 'Увійти через Google',
        onclick: function () { signIn(); }
      }, h('span', { class: 'acc-signin__g', 'aria-hidden': 'true', html: ICONS.google }), h('span', { class: 'acc-signin__txt' }, 'Увійти')));
    } else {
      slot.appendChild(h('button', {
        type: 'button', class: 'acc-chip', 'aria-haspopup': 'dialog',
        'aria-label': 'Мій профіль — ' + (u.name || u.email),
        onclick: function () { openProfile(); }
      }, avatarEl(u, 'sm'), h('span', { class: 'acc-chip__name' }, firstName(u))));
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Публічні методи                                                    */
  /* ------------------------------------------------------------------ */
  var initPromise = null;
  function init() {
    if (initPromise) return initPromise;
    renderSlot();
    var boot = state.mode === 'firebase'
      ? initFirebase().catch(function (err) {
          console.error('[Shelest] Firebase не ініціалізовано', err);
          state.fbError = err;
          state.user = null;
        })
      : initDemo();
    initPromise = boot.then(function () {
      state.ready = true;
      emit();
      return publicUser();
    });
    return initPromise;
  }

  function signIn() {
    if (state.user) return Promise.resolve(publicUser());
    if (!state.ready) return init().then(function () { return state.user ? publicUser() : (state.mode === 'firebase' ? signInFirebase() : signInDemo()); });
    return state.mode === 'firebase' ? signInFirebase() : signInDemo();
  }

  function signOut() {
    var job;
    if (state.mode === 'firebase') {
      job = state.fb ? state.fb.auth.signOut() : Promise.resolve();
    } else {
      lsDel(LS_SESSION);
      state.user = null;
      emit();
      job = Promise.resolve();
    }
    return job.then(function () {
      if (drawer && drawer.layer.isOpen) drawer.layer.close('signout');
      toast('Ви вийшли з акаунта');
    }).catch(function (err) {
      console.error('[Shelest] signOut', err);
      toast('Не вдалося вийти. Спробуйте ще раз.');
    });
  }

  function saveProfile(partial) {
    if (!state.user) return Promise.reject(new Error('not-signed-in'));
    var limits = { name: 60, phone: 20, address: 200, avatar: MAX_AVATAR_CHARS };
    var clean = {};
    Object.keys(limits).forEach(function (k) {
      if (partial && Object.prototype.hasOwnProperty.call(partial, k)) {
        var v = partial[k] == null ? '' : String(partial[k]);
        if (k === 'avatar' && v && !isSafeImage(v)) return;
        clean[k] = v.slice(0, limits[k]);
      }
    });
    var uid = state.user.uid;
    var job;
    if (state.mode === 'firebase') {
      if (!state.fb) return Promise.reject(new Error('firebase-unavailable'));
      var data = Object.assign({}, clean, {
        email: state.user.email || '',
        updatedAt: state.fb.fb.firestore.FieldValue.serverTimestamp()
      });
      job = state.fb.db.collection('profiles').doc(uid).set(data, { merge: true });
    } else {
      job = new Promise(function (resolve, reject) {
        try {
          var users = demoUsers();
          users[uid] = Object.assign({}, users[uid] || state.user, clean, { uid: uid });
          lsSet(LS_USERS, users);
          resolve();
        } catch (e) { reject(e); }
      });
    }
    return job.then(function () {
      if (!state.user || state.user.uid !== uid) return publicUser();
      state.user = Object.assign({}, state.user, clean);
      emit();
      return publicUser();
    });
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return function () {};
    var off = subscribe(fn);
    if (state.ready) {
      try { fn(publicUser()); } catch (e) { console.error('[Shelest] onChange handler error', e); }
    }
    return off;
  }

  window.ShelestAuth = {
    init: init,
    signIn: signIn,
    signOut: signOut,
    openProfile: openProfile,
    saveProfile: saveProfile,
    onChange: onChange,
    get user() { return publicUser(); },
    get mode() { return state.mode; },
    get ready() { return state.ready; },
    db: function () { return state.fb ? state.fb.db : null; },
    firebase: function () { return state.fb ? state.fb.fb : null; },
    // спільні UI-хелпери (використовує js/reviews.js)
    ui: {
      h: h, icon: icon, toast: toast, avatarEl: avatarEl, initials: initials,
      firstName: firstName, createLayer: createLayer, isSafeImage: isSafeImage
    }
  };
})();
