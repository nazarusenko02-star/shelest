/* =========================================================
   SHELEST — 3D dish viewer
   A ceramic plate rendered with CSS 3D (layered discs for
   thickness). Click → the dish "explodes" into ingredient
   orbs orbiting above the plate; side panel shows recipe.
   ========================================================= */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = (x) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const easeInOut = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let els = {};
  let list = [], idx = 0, cat = null, base = '';
  let exploded = false;
  let t = 0;               // explosion timeline 0..1(+stagger)
  let theta = 0;           // ring rotation (rad)
  let spin = 0;            // plate spin (deg)
  let tilt = 52, tiltTarget = 52;
  let plateY = 0;          // px offset of plate
  let raf = 0, last = 0;
  let drag = null, velocity = 0;
  let orbs = [];
  let hot = -1;
  let pushed = false;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function init() {
    els = {
      root: $('viewer'), stage: $('vStage'), scene: $('vScene'), plate: $('vPlate'), body: $('vPlateBody'), food: $('vFood'),
      shadow: $('vShadow'), ingr: $('vIngr'), links: $('vLinks'), ghost: $('vGhost'), hint: $('vHint'), hintText: $('vHintText'),
      toggle: $('vToggle'), prev: $('vPrev'), next: $('vNext'), close: $('vClose'),
      cat: $('vCat'), name: $('vName'), price: $('vPrice'), weight: $('vWeight'), tag: $('vTag'), desc: $('vDesc'),
      chips: $('vChips'), steps: $('vSteps'), ingLabel: $('vIngLabel'), recipeLabel: $('vRecipeLabel'), panel: $('vPanel')
    };
    if (!els.root) return;

    // Ceramic thickness: stacked discs going "down" in Z
    const layers = 14;
    let html = '';
    for (let i = 1; i <= layers; i++) {
      const k = i / layers;
      const l = Math.round(lerp(232, 150, k));
      const inset = i > layers - 4 ? (i - (layers - 4)) * 2.2 : 0; // foot ring tapers
      html += `<span style="transform:translateZ(${-i * 1.5}px);inset:${inset}%;background:rgb(${l},${l - 3},${l - 12})"></span>`;
    }
    els.body.innerHTML = html;

    els.toggle.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    els.prev.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
    els.next.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
    els.close.addEventListener('click', close);

    els.stage.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    document.addEventListener('keydown', (e) => {
      if (els.root.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if ((e.key === ' ' || e.key === 'Enter') && !/BUTTON|A|INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); toggle(); }
    });
    window.addEventListener('popstate', () => { if (!els.root.hidden) close(true); });
    window.addEventListener('resize', layout);

    els.chips.addEventListener('pointerover', (e) => { const li = e.target.closest('li[data-i]'); if (li) setHot(+li.dataset.i); });
    els.chips.addEventListener('pointerleave', () => setHot(-1));
    els.ingr.addEventListener('pointerover', (e) => { const o = e.target.closest('.ingr'); if (o) setHot(+o.dataset.i); });
    els.ingr.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest('.ingr')) setHot(-1); });
  }

  /* ---------------- public ---------------- */
  function open(category, itemIndex, items) {
    if (!els.root) return;
    cat = category;
    list = items || category.items;
    idx = clamp(itemIndex || 0, 0, list.length - 1);
    base = (window.SHELEST_MENU && window.SHELEST_MENU.imgBase) || '';
    els.root.hidden = false;
    requestAnimationFrame(() => els.root.classList.add('is-open'));
    document.body.classList.add('no-scroll');
    if (!pushed) { try { history.pushState({ shelestViewer: 1 }, ''); pushed = true; } catch (e) { /* noop */ } }
    render();
    layout();
    last = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
    setTimeout(() => els.close.focus({ preventScroll: true }), 50);
  }

  function close(fromPop) {
    if (els.root.hidden) return;
    els.root.classList.remove('is-open', 'is-exploded');
    els.root.hidden = true;
    document.body.classList.remove('no-scroll');
    cancelAnimationFrame(raf);
    if (pushed && fromPop !== true) { pushed = false; try { history.back(); } catch (e) { /* noop */ } }
    pushed = false;
  }

  function step(dir) {
    if (list.length < 2) return;
    idx = (idx + dir + list.length) % list.length;
    els.food.animate([{ opacity: 0, transform: `rotate(${dir * 40}deg) scale(.85)` }, { opacity: 1, transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)' });
    render();
  }

  function toggle() {
    if (!orbs.length) return;
    exploded = !exploded;
    els.root.classList.toggle('is-exploded', exploded);
    tiltTarget = exploded ? 66 : 52;
    els.toggle.textContent = exploded ? 'Зібрати' : 'Розкласти';
    els.hintText.textContent = exploded ? 'Натисніть ще раз, щоб зібрати назад' : 'Натисніть на страву, щоб розкласти її на інгредієнти';
    if (reduceMotion) t = exploded ? 2 : 0;
  }

  /* ---------------- render item ---------------- */
  function render() {
    const it = list[idx];
    if (!it) return;
    exploded = false; t = 0; hot = -1;
    els.root.classList.remove('is-exploded');
    els.toggle.textContent = 'Розкласти';
    els.hintText.textContent = 'Натисніть на страву, щоб розкласти її на інгредієнти';
    tiltTarget = 52;

    const ing = Array.isArray(it.ing) ? it.ing : [];
    const firstEmoji = ing[0] ? ing[0][0] : '🍽️';
    els.food.innerHTML = it.img
      ? `<img src="${esc(base + it.img)}" alt="${esc(it.n)}" draggable="false" />`
      : `<div class="ph">${esc(firstEmoji)}</div>`;

    els.ghost.textContent = it.n;
    els.cat.innerHTML = `<span></span>${esc(cat ? cat.name : '')}`;
    els.name.textContent = it.n;
    els.price.textContent = `${it.p} ₴`;
    els.weight.textContent = it.w || '';
    els.tag.textContent = it.tag || '';
    els.desc.textContent = it.d || '';
    els.ingLabel.textContent = (cat && cat.ingLabel) || 'Інгредієнти';
    els.recipeLabel.textContent = (cat && cat.recipeLabel) || 'Рецепт';
    els.chips.innerHTML = ing.map((p, i) => `<li data-i="${i}"><span aria-hidden="true">${esc(p[0])}</span>${esc(p[1])}</li>`).join('');
    els.steps.innerHTML = (it.r || []).map((s) => `<li>${esc(s)}</li>`).join('');
    els.panel.scrollTop = 0;
    els.prev.style.visibility = els.next.style.visibility = list.length > 1 ? 'visible' : 'hidden';
    els.toggle.disabled = ing.length === 0;

    // ingredient orbs
    els.ingr.innerHTML = ing.map((p, i) =>
      `<div class="ingr" data-i="${i}"><div class="ingr__orb" aria-hidden="true">${esc(p[0])}</div><span class="ingr__label">${esc(p[1])}</span></div>`
    ).join('');
    orbs = Array.from(els.ingr.children).map((el, i) => ({ el, i, bob: Math.random() * TAU }));
    els.hint.style.opacity = ing.length ? 1 : 0;
    layout();
  }

  function setHot(i) {
    if (hot === i) return;
    hot = i;
    orbs.forEach((o) => o.el.classList.toggle('is-hot', o.i === i));
    Array.from(els.chips.children).forEach((li) => li.classList.toggle('is-hot', +li.dataset.i === i));
  }

  /* ---------------- geometry ---------------- */
  let W = 800, H = 600, P = 380, orbSize = 86;
  function layout() {
    if (!els.stage) return;
    const r = els.stage.getBoundingClientRect();
    W = r.width || window.innerWidth; H = r.height || window.innerHeight;
    P = Math.round(Math.min(W * 0.6, H * 0.62, 460));
    orbSize = Math.round(clamp(Math.min(W, H) * 0.13, 56, 92) * (orbs.length > 7 ? 0.82 : 1));
    els.stage.style.setProperty('--plate', P + 'px');    els.ingr.style.setProperty('--orb', orbSize + 'px');
    els.links.setAttribute('viewBox', `0 0 ${W} ${H}`);
  }

  /* ---------------- pointer ---------------- */
  function onDown(e) {
    if (e.target.closest('.viewer__controls')) return;
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0, onOrb: !!e.target.closest('.ingr') };
    velocity = 0;
    els.stage.classList.add('is-dragging');
  }
  function onMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    spin += dx * 0.45;
    theta += dx * 0.006;
    velocity = dx * 0.006;
    tiltTarget = clamp(tiltTarget + dy * 0.18, 18, 74);
  }
  function onUp(e) {
    if (!drag) return;
    const wasClick = drag.moved < 6 && !drag.onOrb;
    drag = null;
    els.stage.classList.remove('is-dragging');
    if (wasClick && e.target && els.stage.contains(e.target) && !e.target.closest('.viewer__controls')) toggle();
  }

  /* ---------------- loop ---------------- */
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const n = orbs.length;

    // timeline
    const span = 1 + Math.max(0, n - 1) * 0.07;
    t = exploded ? Math.min(span, t + dt * 1.6) : Math.max(0, t - dt * 2.2);

    // idle motion
    if (!drag) {
      spin += dt * (exploded ? 4 : 9);
      velocity *= 0.94;
      theta += velocity + dt * 0.18;
    }
    tilt = lerp(tilt, tiltTarget, 1 - Math.pow(0.001, dt));
    const globalE = easeInOut(clamp(t / span, 0, 1));
    plateY = lerp(0, H * 0.2, globalE);
    const scale = lerp(1, 0.78, globalE);
    const float = reduceMotion ? 0 : Math.sin(now / 1100) * 6;

    els.plate.style.transform = `translate3d(0, ${plateY + float}px, 0) scale(${scale}) rotateX(${tilt}deg) rotateZ(${spin}deg)`;
    els.shadow.style.transform = `translate3d(0, ${plateY + P * 0.08}px, -200px) scale(${scale * (1 - float / 120)}, ${scale * 0.32})`;
    els.shadow.style.opacity = 0.9 - float / 40;

    // ingredient positions
    const cx = W / 2;
    const plateCx = W / 2, plateCy = H / 2 + plateY + float;
    const rxBase = W < 600 ? W * 0.33 : Math.min(W * 0.4, 400);
    const twoRings = n > 6;
    let linesHtml = '';
    for (let k = 0; k < n; k++) {
      const o = orbs[k];
      const local = clamp((t - k * 0.07) / 1, 0, 1);
      const e = exploded ? easeOutBack(local) : easeInOut(local);
      const ring = twoRings ? k % 2 : 0;
      const countInRing = twoRings ? Math.ceil((n - ring) / 2) : n;
      const posInRing = twoRings ? Math.floor(k / 2) : k;
      const rx = ring ? rxBase * 0.62 : rxBase;
      const ry = rx * (ring ? 0.26 : 0.28);
      const cy = twoRings ? H / 2 - H * (ring ? 0.3 : 0.02) : H / 2 - H * 0.1;
      const a = theta * (ring ? -1 : 1) + (TAU * posInRing) / countInRing + (ring ? Math.PI / countInRing : 0);
      const depth = Math.sin(a); // -1 back … 1 front
      const bob = reduceMotion ? 0 : Math.sin(now / 900 + o.bob) * 6;
      const tx = cx + Math.cos(a) * rx;
      const ty = cy + depth * ry + bob;
      const x = lerp(plateCx, tx, e);
      const y = lerp(plateCy, ty, e);
      const s = lerp(0.2, 0.74 + 0.32 * ((depth + 1) / 2), clamp(e, 0, 1.2));
      const op = clamp(local * 1.6, 0, 1) * (0.5 + 0.5 * ((depth + 1) / 2));
      o.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -${orbSize / 2}px) scale(${s})`;
      o.el.style.opacity = o.i === hot ? 1 : op;
      o.el.style.zIndex = String(100 + Math.round(depth * 50));
      if (local > 0.02) {
        const lo = (o.i === hot ? 0.9 : 0.35) * clamp(local, 0, 1) * (0.4 + 0.6 * ((depth + 1) / 2));
        linesHtml += `<line x1="${plateCx.toFixed(1)}" y1="${(plateCy - P * 0.05 * scale).toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" style="opacity:${lo.toFixed(3)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" style="opacity:${lo.toFixed(3)}"/>`;
      }
    }
    els.links.innerHTML = linesHtml;
    els.hint.style.opacity = n ? (exploded ? 0.75 : 1) : 0;

    raf = requestAnimationFrame(loop);
  }

  window.ShelestViewer = { init, open, close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
