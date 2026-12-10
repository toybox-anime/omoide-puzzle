// 指でピースを動かして、はめるための盤。
// 組み立て（みんなのピース）と、ひとりで遊ぶ、の両方で使う。
(function () {
  'use strict';

  var TRAY = 0.6;      // 置き場のピースは小さめに置く
  var SNAP = 0.28;     // ピースの大きさのこれくらいまで近づけば、はまる

  // opts:
  //   cols, rows, cellW, cellH, M  … 元の大きさ（どの単位でもよい）
  //   pathFor(i)  … i 番目のピースの形（箱の左上が原点、箱は cellW+2M × cellH+2M）
  //   paint(i, g) … 箱の大きさで、ピースの絵を描く（形で切らなくてよい）
  //   pieces      … 動かすピースの番号
  //   placed      … はじめからはまっている番号 {i: true}
  //   onPlace(i), onDone(), drawFinal(g, w, h)
  /* はまる音：木のピースを置いたような、小さな「コトッ」。音の部品は持たず、その場で作る。
   * iPhone はマナーモードのときは鳴らさない（ambient にする） */
  var audio = null;
  function wakeAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      if (!audio) audio = new AC();
      if (audio.state === 'suspended') audio.resume();
    } catch (e) { audio = null; }
  }

  function knock() {
    if (!audio || audio.state !== 'running') return;
    try {
      var t = audio.currentTime;
      var out = audio.createGain();
      out.gain.value = 0.35;
      out.connect(audio.destination);
      // 低い「コ」：すぐ下がって消える
      var o = audio.createOscillator();
      var og = audio.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.06);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(1, t + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(og); og.connect(out);
      o.start(t); o.stop(t + 0.1);
      // かたい「トッ」：短いざらざらした音
      var len = Math.floor(audio.sampleRate * 0.02);
      var buf = audio.createBuffer(1, len, audio.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var n = audio.createBufferSource();
      n.buffer = buf;
      var f = audio.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800;
      f.Q.value = 1.2;
      var ng = audio.createGain();
      ng.gain.value = 0.5;
      n.connect(f); f.connect(ng); ng.connect(out);
      n.start(t);
    } catch (e) { /* 鳴らせなくても続ける */ }
  }

  function create(canvas, opts) {
    var g = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var placed = {};
    var loose = [];          // 下にあるものから順。{i, x, y}（元の単位、ピースの中心）
    var sprites = {};
    var paths = {};
    var drag = null;
    var done = false;
    var dead = false;        // destroy したあと
    var s = 1, W = 0, boardW = 0, boardH = 0, trayTop = 0, H = 0;
    var queued = false;
    var popAt = {};          // はまった時刻（少し沈んで戻る動きに使う）
    var POP = 220;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var lastFull = 0;

    Object.keys(opts.placed || {}).forEach(function (k) { placed[k] = true; });

    var boxW = opts.cellW + 2 * opts.M, boxH = opts.cellH + 2 * opts.M;

    function target(i) {
      return {
        x: (i % opts.cols + 0.5) * opts.cellW,
        y: (Math.floor(i / opts.cols) + 0.5) * opts.cellH
      };
    }

    function pathOf(i) {
      if (!paths[i]) paths[i] = opts.pathFor(i);
      return paths[i];
    }

    // 画面の大きさに合わせて、盤と置き場の大きさを決める
    // 盤は左にそろえ、置き場は画面の幅いっぱいに使う。
    // 全体が画面の高さの4分の3くらいに収まるよう、盤を小さくする
    function layout() {
      // 画面が隠れているあいだは幅が測れないので、だいたいの幅にする
      var full = lastFull = canvas.parentNode.clientWidth ||
        Math.max(240, Math.min(520, document.documentElement.clientWidth - 40));
      var count = loose.filter(function (p) { return p.tray; }).length;
      var maxH = Math.max(320, window.innerHeight * 0.74);
      var bw = full, perRow = 2, trayH = 0;
      for (var n = 0; n < 8; n++) {
        s = bw / (opts.cols * opts.cellW);
        perRow = Math.max(2, Math.floor(full / (boxW * s * TRAY) * 0.92));
        var rows = Math.max(1, Math.ceil(count / perRow));
        trayH = count ? boxH * s * TRAY * (1 + (rows - 1) * 0.62) + full * 0.06 : 0;
        boardH = opts.rows * opts.cellH * s;
        if (done || boardH + trayH <= maxH) break;
        bw *= Math.max(0.6, Math.sqrt(maxH / (boardH + trayH)));
      }
      W = full;
      boardW = bw;
      trayTop = boardH + full * 0.06;
      H = done ? boardH : boardH + trayH;   // そろったら、置き場はいらない
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      makeSprites();
      return perRow;
    }

    // ピースの絵を、画面の大きさで1回だけ作っておく
    function makeSprites() {
      Object.keys(sprites).forEach(function (k) { sprites[k].width = sprites[k].height = 0; });
      sprites = {};
      var k = s * dpr;
      var sw = Math.ceil(boxW * k), sh = Math.ceil(boxH * k);
      var all = loose.map(function (p) { return p.i; }).concat(Object.keys(placed).map(Number));
      var raw = document.createElement('canvas');
      raw.width = sw; raw.height = sh;
      var rg = raw.getContext('2d');
      all.forEach(function (i) {
        rg.setTransform(1, 0, 0, 1, 0, 0);
        rg.clearRect(0, 0, sw, sh);
        rg.setTransform(k, 0, 0, k, 0, 0);
        opts.paint(i, rg);
        var c = document.createElement('canvas');
        c.width = sw; c.height = sh;
        var cg = c.getContext('2d');
        cg.setTransform(k, 0, 0, k, 0, 0);
        cg.save();
        cg.clip(pathOf(i));
        cg.setTransform(1, 0, 0, 1, 0, 0);
        cg.drawImage(raw, 0, 0);
        cg.restore();
        // 線ちょうどで切ると、となりとのあいだに細いすじが出るので、線の上を絵でなぞる
        cg.strokeStyle = cg.createPattern(raw, 'no-repeat');
        cg.lineWidth = 1.5 / s;
        cg.stroke(pathOf(i));
        sprites[i] = c;
      });
      raw.width = raw.height = 0;
    }

    function color(name, fallback) {
      var v = getComputedStyle(canvas).getPropertyValue(name).trim();
      return v || fallback;
    }

    function draw() {
      queued = false;
      if (dead) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (done && opts.drawFinal) { opts.drawFinal(g, boardW, boardH); return; }
      g.fillStyle = color('--paper-deep', '#ebe4d6');
      g.fillRect(0, 0, boardW, boardH);
      g.strokeStyle = color('--line', '#d9d9d9');
      g.lineWidth = 1;
      g.strokeRect(0.5, 0.5, boardW - 1, boardH - 1);
      var now = performance.now(), moving = false;
      Object.keys(placed).forEach(function (k) {
        var t = target(Number(k));
        // はまった瞬間：少し縮んで（押しこまれて）、元の大きさに戻る
        var p = popAt[k] ? (now - popAt[k]) / POP : 1;
        var sc = 1;
        if (p < 1) { sc = 1 - 0.05 * Math.sin(p * Math.PI); moving = true; }
        else delete popAt[k];
        put(Number(k), t.x, t.y, sc);
      });
      if (moving) redraw();
      loose.forEach(function (p) { put(p.i, p.x, p.y, scaleOf(p)); });
    }

    function scaleOf(p) {
      if (drag && drag.p === p) return 1;
      return p.tray ? TRAY : 1;
    }

    function put(i, x, y, k) {
      var sp = sprites[i];
      if (!sp) return;
      var w = boxW * s * k, h = boxH * s * k;
      g.drawImage(sp, x * s - w / 2, y * s - h / 2, w, h);
    }

    function redraw() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(draw);
    }

    // 置き場に、ばらばらに並べる
    function scatter(list, perRow) {
      var stepX = (W - boxW * s * TRAY) / Math.max(1, perRow - 1);
      var order = list.slice();
      for (var j = order.length - 1; j > 0; j--) {
        var r = Math.floor(Math.random() * (j + 1));
        var t = order[j]; order[j] = order[r]; order[r] = t;
      }
      order.forEach(function (p, n) {
        var col = n % perRow, row = Math.floor(n / perRow);
        var jx = (Math.random() - 0.5) * stepX * 0.35 + (row % 2 ? stepX * 0.3 : 0);
        var x = boxW * s * TRAY / 2 + col * stepX + jx;
        var y = trayTop + boxH * s * TRAY * (0.5 + row * 0.62) + (Math.random() - 0.5) * W * 0.02;
        p.x = Math.max(boxW * s * TRAY / 2, Math.min(W - boxW * s * TRAY / 2, x)) / s;
        p.y = y / s;
      });
    }

    // 置き場のピースだけ並べ直す。盤の上に置いたものは、そのまま
    function relayout() {
      var perRow = layout();
      scatter(loose.filter(function (p) { return p.tray; }), perRow);
      redraw();
    }

    function add(list) {
      list.forEach(function (i) {
        if (placed[i] || loose.some(function (p) { return p.i === i; })) return;
        loose.push({ i: i, x: 0, y: 0, tray: true });
      });
      relayout();
    }

    function point(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
    }

    function hit(pt) {
      for (var n = loose.length - 1; n >= 0; n--) {
        var p = loose[n], k = scaleOf(p);
        // ピースの箱の中の位置に直して、形の中か調べる
        var bx = (pt.x - p.x) / k + boxW / 2, by = (pt.y - p.y) / k + boxH / 2;
        if (bx < 0 || by < 0 || bx > boxW || by > boxH) continue;
        if (g.isPointInPath(pathOf(p.i), bx, by) || inBody(bx, by)) return n;
      }
      return -1;
    }

    // 指は太いので、形の少し外でもつかめるようにする
    function inBody(bx, by) {
      var m = opts.M * 0.6;
      return bx > m && bx < boxW - m && by > m && by < boxH - m;
    }

    function down(e) {
      if (done || drag) return;
      var pt = point(e);
      g.setTransform(1, 0, 0, 1, 0, 0);
      var n = hit(pt);
      if (n === -1) return;
      e.preventDefault();
      wakeAudio();   // 音は、さわったときにしか準備できない
      var p = loose.splice(n, 1)[0];
      loose.push(p);                    // いちばん上に
      drag = { p: p, id: e.pointerId, dx: p.x - pt.x, dy: p.y - pt.y };
      // 置き場の小さいピースは、つかんだ指の位置を中心に大きくする
      if (p.tray) { drag.dx /= TRAY; drag.dy /= TRAY; }
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
      redraw();
    }

    function move(e) {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      var pt = point(e);
      drag.p.x = Math.max(0, Math.min(W / s, pt.x + drag.dx));
      drag.p.y = Math.max(0, Math.min(H / s, pt.y + drag.dy));
      redraw();
    }

    function up(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var p = drag.p;
      drag = null;
      wakeAudio();   // iPhone は、指を離したときに準備できることが多い
      p.tray = p.y * s > boardH;
      var t = target(p.i);
      var near = Math.hypot(p.x - t.x, p.y - t.y) < Math.min(opts.cellW, opts.cellH) * SNAP;
      if (e.type === 'pointerup' && near) { snap(p); return; }
      redraw();
    }

    // キーボードで遊ぶ人のために：Enter かスペースで、置き場のピースを1枚ずつはめる
    function key(e) {
      if (done || drag || !loose.length) return;
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      e.preventDefault();
      wakeAudio();
      snap(loose[loose.length - 1]);
    }

    // ピースを、はまる場所に置く（指で置いたときも、キーボードのときも同じ）
    function snap(p) {
      loose.splice(loose.indexOf(p), 1);
      placed[p.i] = true;
      if (!reduce) popAt[p.i] = performance.now();
      // 手に「カチッ」と伝える（震えるスマホだけ。iPhone は震えない）
      if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) { /* 使えない */ } }
      knock();
      if (opts.onPlace) opts.onPlace(p.i);
      if (!loose.length) {
        // 最後の1枚が「カチッ」とはまるのを見せてから、そろった画面にする
        redraw();
        setTimeout(function () {
          if (dead) return;     // そのあいだに、やり直した
          done = true;
          layout();
          redraw();
          if (opts.onDone) opts.onDone();
        }, reduce ? 0 : POP + 60);
        return;
      }
      redraw();
    }

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('keydown', key);

    var resizeTimer = 0;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (!canvas.isConnected || canvas.hidden) return;
        // スマホはスクロールでも高さが変わるので、幅が変わったときだけ並べ直す
        fit();
      }, 150);
    }

    function fit() {
      var now = canvas.parentNode.clientWidth;
      if (now && now !== lastFull) relayout();
    }
    window.addEventListener('resize', onResize);

    add(opts.pieces || []);

    return {
      add: add,
      fit: fit,
      // 動作確認用：ばらばらのピースの位置と、はまる場所（画面の座標）
      spots: function () {
        var r = canvas.getBoundingClientRect();
        return loose.map(function (p) {
          var t = target(p.i);
          return { i: p.i, x: r.left + p.x * s, y: r.top + p.y * s, tx: r.left + t.x * s, ty: r.top + t.y * s };
        });
      },
      isDone: function () { return done; },
      left: function () { return loose.length; },
      destroy: function () {
        dead = true;
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
        canvas.removeEventListener('keydown', key);
        window.removeEventListener('resize', onResize);
        Object.keys(sprites).forEach(function (k) { sprites[k].width = sprites[k].height = 0; });
        sprites = {};
        canvas.width = canvas.height = 0;
      }
    };
  }

  window.PuzzleBoard = { create: create };
})();
