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

  /* ---------- ジグソーの形 ----------
   * 1マスを 100 とし、箱（150×150）の中の 25〜125 がマス。凸は外へ最大 22 出る。
   * となり合う辺は、片方が凸ならもう片方が凹になる。
   */
  var SIDE_V = [[1, -1], [-1, 1]]; // [行][列と列のあいだ]：1 = 左のピースが右へ凸
  var SIDE_H = [-1, 1, -1];        // [列]：1 = 上のピースが下へ凸
  // 辺の形（辺の長さを 1 として、進む向き t と外向き h）
  var KNOB = [
    [0.37, 0], [0.42, 0, 0.43, 0.04, 0.40, 0.09], [0.36, 0.17, 0.42, 0.22, 0.50, 0.22],
    [0.58, 0.22, 0.64, 0.17, 0.60, 0.09], [0.57, 0.04, 0.58, 0, 0.63, 0], [1, 0]
  ];

  function edgeSigns(c, r) {
    return {
      top: r === 0 ? 0 : -SIDE_H[c],
      right: c === 2 ? 0 : SIDE_V[r][c],
      bottom: r === 1 ? 0 : SIDE_H[c],
      left: c === 0 ? 0 : -SIDE_V[r][c - 1]
    };
  }

  // 箱の大きさ size(px) のときの、ピースの形（clip-path の path）
  function piecePath(c, r, size) {
    var k = size / 150;
    var sg = edgeSigns(c, r);
    var corners = [[25, 25], [125, 25], [125, 125], [25, 125]];
    var signs = [sg.top, sg.right, sg.bottom, sg.left];
    var d = 'M' + (25 * k) + ' ' + (25 * k);
    function pt(a, dx, dy, nx, ny, t, h, sign) {
      return ((a[0] + dx * t * 100 + nx * h * 100 * sign) * k).toFixed(2) + ' ' +
             ((a[1] + dy * t * 100 + ny * h * 100 * sign) * k).toFixed(2);
    }
    for (var i = 0; i < 4; i++) {
      var a = corners[i], b = corners[(i + 1) % 4];
      var dx = (b[0] - a[0]) / 100, dy = (b[1] - a[1]) / 100;
      var nx = dy, ny = -dx; // 外向き
      if (!signs[i]) { d += ' L' + (b[0] * k) + ' ' + (b[1] * k); continue; }
      KNOB.forEach(function (seg) {
        if (seg.length === 2) d += ' L' + pt(a, dx, dy, nx, ny, seg[0], seg[1], signs[i]);
        else d += ' C' + pt(a, dx, dy, nx, ny, seg[0], seg[1], signs[i]) + ' ' +
                         pt(a, dx, dy, nx, ny, seg[2], seg[3], signs[i]) + ' ' +
                         pt(a, dx, dy, nx, ny, seg[4], seg[5], signs[i]);
      });
    }
    return d + ' Z';
  }

  var cutSize = 0;
  function cutPieces() {
    var size = tiles.length ? tiles[0].el.clientWidth : 0;
    if (!size || size === cutSize) return;
    cutSize = size;
    tiles.forEach(function (t, i) {
      t.el.style.clipPath = 'path("' + piecePath(i % 3, Math.floor(i / 3), size) + '")';
    });
  }

  /* ---------- 年が進む・フィルムの日付 ----------
   * 今日から 3年2か月（38か月）たつと、そろう。
   */
  var yearEl = document.getElementById('demo-year');
  var stampEl = document.getElementById('demo-stamp');
  var today = new Date();
  var MONTHS = 38;
  function monthAfter(n) { return new Date(today.getFullYear(), today.getMonth() + n, 1); }
  var meet = monthAfter(MONTHS);
  if (stampEl) {
    stampEl.textContent = "'" + String(meet.getFullYear()).slice(-2) + ' ' +
      (meet.getMonth() + 1) + ' ' + Math.min(today.getDate(), 28);
  }

  function placeTime(amount, done) {
    if (yearEl) {
      var m = monthAfter(done ? MONTHS : Math.round(amount * MONTHS));
      yearEl.innerHTML = m.getFullYear() + '<small>.' + (m.getMonth() + 1) + '</small>';
    }
    if (stampEl) stampEl.classList.toggle('is-shown', done);
  }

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
    var home = 0, sum = 0;
    cutPieces();
    tiles.forEach(function (t) {
      var p = place(t);
      sum += p;
      if (p === 1 && !t.drag) home++;
    });
    placeTitle(Math.max(scroll, home / tiles.length));
    placeTime(sum / tiles.length, home === tiles.length);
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
      scroll = clamp(window.scrollY / (stage.clientHeight * 0.6));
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
      // （箱はマスの 1.5 倍の大きさ）
      if (e.type === 'pointerup' && dist < t.el.clientWidth / 1.5 * 0.4) t.snapped = true;
      t.drag = null;
      t.el.classList.remove('is-dragging');
      render();
    }
    t.el.addEventListener('pointerup', end);
    t.el.addEventListener('pointercancel', end);
  });

  /* ---------- 使いかたの絵 ----------
   * 見本と同じ形のピースで、分ける・持っておく・集まる の3つの場面を描く。
   */
  (function drawHowto() {
    var COLORS = ['#1e5a4c', '#2b6e5e', '#3a8270', '#4a9583', '#5aa896', '#6bbaa8'];
    var BOX = 45, CELL = 30, M = 7.5;  // 箱 45 = マス 30 + 凸の余白 7.5 ずつ
    var SCENES = {
      // マスの左上の位置 [x, y, 回転]
      split: function (c, r) { return [31 + c * 34, 14 + r * 38, 0]; },
      keep: function (c, r, i) {
        return [[6, 6, -12], [64, 2, 8], [122, 10, 14], [18, 62, 10], [72, 64, -9], [126, 58, -15]][i];
      },
      meet: function (c, r) { return [35 + c * CELL, 20 + r * CELL, 0]; }
    };
    Array.prototype.forEach.call(document.querySelectorAll('.howto-pic'), function (svg) {
      var where = SCENES[svg.getAttribute('data-scene')];
      if (!where) return;
      var html = '';
      for (var i = 0; i < 6; i++) {
        var c = i % 3, r = Math.floor(i / 3);
        var w = where(c, r, i);
        html += '<path fill="' + COLORS[i] + '" d="' + piecePath(c, r, BOX) + '" transform="translate(' +
          (w[0] - M) + ' ' + (w[1] - M) + ') rotate(' + w[2] + ' ' + (M + CELL / 2) + ' ' + (M + CELL / 2) + ')"/>';
      }
      svg.innerHTML = html;
    });
  })();

  // 画面の幅が変わったら、ピースの形を切り直す（別の画面にいるあいだに変わったときも）
  if (window.ResizeObserver) new ResizeObserver(cutPieces).observe(stage);

  onScroll();
  render();
})();
