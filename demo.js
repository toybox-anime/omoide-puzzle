/*
 * はじめの画面の見本。散らばった6つのピースを、
 *   ・画面を下にずらす（ずらすほど1枚ずつ戻ってくる）
 *   ・指でつまんで、元の場所の近くで離す（ぴたっとはまる）
 * のどちらでも組み上げられる。全部そろうと「3年2か月ぶりに、そろいました。」
 *
 * 見本の写真を使うときは、style.css の .demo-tile の --tile に url("sample.jpg") を入れる。
 */
(function () {
  'use strict';

  var demo = document.getElementById('demo');
  if (!demo) return;
  var stage = demo.querySelector('.demo-stage');
  var title = document.getElementById('demo-title');
  var hint = document.getElementById('demo-hint');
  var HINT = '<span class="nb">ピースを指で動かすか、</span><span class="nb">画面を下にずらすと組み上がります。</span>';
  var ORDER = [3, 0, 5, 1, 4, 2]; // 画面をずらしたときに戻ってくる順

  var tiles = Array.prototype.map.call(demo.querySelectorAll('.demo-tile'), function (el, i) {
    return {
      el: el,
      label: el.querySelector('span'),
      dx: Number(el.getAttribute('data-dx')),
      dy: Number(el.getAttribute('data-dy')),
      rot: Number(el.getAttribute('data-rot')),
      order: ORDER.indexOf(i),
      snapped: false,
      drag: null
    };
  });

  var scroll = 0;

  function clamp(v) { return Math.max(0, Math.min(1, v)); }

  // 0 = 散らばっている、1 = 元の場所
  function progress(t) {
    if (t.snapped) return 1;
    return clamp(scroll * 1.6 - t.order * 0.12);
  }

  // 散らばり具合 p のときの、元の場所からのずれ（px）
  function offset(t, p) {
    return {
      x: t.dx / 100 * stage.clientWidth * (1 - p),
      y: t.dy / 100 * stage.clientHeight * (1 - p)
    };
  }

  function place(t) {
    var p = t.drag ? t.drag.p : progress(t);
    var o = offset(t, p);
    if (t.drag) { o.x += t.drag.x; o.y += t.drag.y; }
    var scale = 0.72 + 0.28 * p;
    t.el.style.transform = 'translate(' + o.x + 'px,' + o.y + 'px) rotate(' + (t.rot * (1 - p)) + 'deg) scale(' + scale + ')';
    t.label.style.opacity = String(1 - p);
    t.el.classList.toggle('is-home', p === 1 && !t.drag);
    return p;
  }

  /* ---------- 見出しの文字もピース ----------
   * 見出しの1文字ずつが散らばっていて、写真と一緒に組み上がる。
   * 画面をずらした量か、はまったピースの数の、多いほうに合わせる。
   */
  var heroChars = [];
  (function splitTitle() {
    var h = document.getElementById('hero-title');
    if (!h) return;
    var n = 0;
    Array.prototype.forEach.call(h.querySelectorAll('.nb'), function (part) {
      var text = part.textContent;
      part.textContent = '';
      part.setAttribute('aria-hidden', 'true');
      Array.from(text).forEach(function (ch) {
        var span = document.createElement('span');
        span.className = 'hero-char';
        span.textContent = ch;
        part.appendChild(span);
        // 文字ごとに決まった、ばらばらの散らばり方
        var a = Math.sin(n * 12.9898 + 1) * 43758.5453, b = Math.sin(n * 78.233 + 2) * 12345.6789;
        var r1 = a - Math.floor(a), r2 = b - Math.floor(b);
        heroChars.push({ el: span, x: (r1 - 0.5) * 1.1, y: (r2 - 0.5) * 1.2, rot: (r1 - r2) * 50, k: n });
        n++;
      });
    });
    heroChars.forEach(function (c) { c.n = n; });
  })();

  function placeTitle(amount) {
    heroChars.forEach(function (c) {
      // 文字ごとに少しずつずらして戻る
      var p = clamp(amount * 2.4 - (c.k / c.n) * 0.6);
      var q = 1 - p;
      c.el.style.transform = 'translate(' + (c.x * q) + 'em,' + (c.y * q) + 'em) rotate(' + (c.rot * q) + 'deg)';
      c.el.style.opacity = String(0.45 + 0.55 * p);
    });
  }

  function render() {
    var home = 0;
    tiles.forEach(function (t) { if (place(t) === 1 && !t.drag) home++; });
    placeTitle(Math.max(scroll, home / tiles.length));
    if (home === tiles.length) {
      title.textContent = '3年2か月ぶりに、そろいました。';
      hint.textContent = 'あなたの写真でも、友達と作れます。';
    } else if (home > 0) {
      title.textContent = 'あと' + (tiles.length - home) + 'ピース。';
      hint.innerHTML = HINT;
    } else {
      title.textContent = '6人で、1ピースずつ持っていた。';
      hint.innerHTML = HINT;
    }
  }

  /* ---------- 画面をずらす ---------- */

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var top = document.getElementById('screen-top');
      if (top && top.hidden) return;
      scroll = clamp(window.scrollY / (stage.clientHeight * 0.9));
      render();
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  /* ---------- 指で動かす ---------- */

  tiles.forEach(function (t) {
    t.el.addEventListener('pointerdown', function (e) {
      if (t.snapped || e.button > 0) return;
      t.drag = { p: progress(t), x: 0, y: 0, sx: e.clientX, sy: e.clientY, id: e.pointerId };
      t.el.setPointerCapture(e.pointerId);
      t.el.classList.add('is-dragging');
    });
    t.el.addEventListener('pointermove', function (e) {
      if (!t.drag || e.pointerId !== t.drag.id) return;
      t.drag.x = e.clientX - t.drag.sx;
      t.drag.y = e.clientY - t.drag.sy;
      place(t);
    });
    function end(e) {
      if (!t.drag || e.pointerId !== t.drag.id) return;
      var o = offset(t, t.drag.p);
      var dist = Math.hypot(o.x + t.drag.x, o.y + t.drag.y);
      // 元の場所の近くで離したら、はまる
      if (e.type === 'pointerup' && dist < t.el.clientWidth * 0.4) t.snapped = true;
      t.drag = null;
      t.el.classList.remove('is-dragging');
      render();
    }
    t.el.addEventListener('pointerup', end);
    t.el.addEventListener('pointercancel', end);
  });

  onScroll();
  render();
})();
