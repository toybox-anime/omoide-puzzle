/*
 * ピース画像の作り方と読み方。
 *
 * ピース1枚 = 写真のかけら + 下の白い帯。
 * 帯のいちばん下に、白黒のマスで「どのパズルの何番目か」などを描く。
 * ファイルの中に情報を埋めると LINE などで送ったときに消えるので、見た目に描いておく。
 *
 * 何年たっても読めるように、形式を変えるときは新しい版を足し、古い版の読み方は消さないこと。
 *   版1（2026-12-07〜）：32マス×2段。どのパズルの何番目か、だけ。
 *   版2：32マス×9段。作った日、そろったら読める手紙のかけら、サイトのアドレスの行を足した。
 *   版3：マスの並びは版2と同じ（版の数だけ 3）。写真のかけらがジグソーの形になった。
 *        かけらのまわりに、凸の入る白い余白（ピース画像の幅の 0.12）がある。
 */
(function () {
  'use strict';

  var SITE = 'toybox-anime.github.io/omoide-puzzle';
  var CELLS = 32;                 // 1段のマスの数（版1・版2 共通。実機の LINE で確かめた大きさ）
  var DAY0 = Date.UTC(2000, 0, 1);

  var V1 = { version: 1, rows: 2, strip: 0.22, sync: [1, 0, 1, 1] };
  var V2 = { version: 2, rows: 9, text: 0.215, sync: [1, 1, 0, 1] };
  V2.strip = V2.text + V2.rows / CELLS;          // 0.215 + 0.28125
  var V2_UNITS = 12;                             // 1枚に入る手紙の文字数（UTF-16 の単位）
  var V3_MARGIN = 0.12;                          // 版3：かけらのまわりの余白（ピース画像の幅に対して）

  /* ---------- 0/1 の並びの道具 ---------- */

  function pushNumber(bits, value, width) {
    for (var i = width - 1; i >= 0; i--) bits.push(Math.floor(value / Math.pow(2, i)) % 2);
  }

  function readNumber(bits, start, width) {
    var v = 0;
    for (var i = 0; i < width; i++) v = v * 2 + bits[start + i];
    return v;
  }

  function crc(bits, width, poly) {
    var top = Math.pow(2, width - 1), mask = Math.pow(2, width) - 1, c = 0;
    for (var i = 0; i < bits.length; i++) {
      var hi = (c & top) ? 1 : 0;
      c = (c << 1) & mask;
      if (hi ^ bits[i]) c ^= poly;
    }
    return c;
  }

  // 手紙をそのまま並べないための、パズルごとに決まる数の列
  function mask16(id, n) {
    var s = (id ^ 0x5a17c3) >>> 0, out = [];
    for (var i = 0; i < n; i++) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      out.push((s >>> 8) & 0xffff);
    }
    return out;
  }

  /* ---------- 版1 ---------- */

  function decodeV1(bits) {
    for (var i = 0; i < 4; i++) if (bits[i] !== V1.sync[i]) return null;
    if (crc(bits.slice(0, 56), 8, 0x07) !== readNumber(bits, 56, 8)) return null;
    if (readNumber(bits, 4, 4) !== 1) return null;
    if (readNumber(bits, 44, 12) !== 0) return null;
    return {
      version: 1,
      id: readNumber(bits, 8, 24),
      cols: readNumber(bits, 32, 3) + 1,
      rows: readNumber(bits, 35, 3) + 1,
      index: readNumber(bits, 38, 6)
    };
  }

  /* ---------- 版2 ----------
   * 288マス：目印4 版4 番号24 横3 縦3 何枚目6 作った日16 手紙の長さ7
   *          手紙のかけら 16×12 会う日まで13 しらべ用16
   * 会う日まで：作った日から、また集まる日までの日数（0 は決めていない）。
   * 前は「予備（いつも0）」だったので、会う日を決めていないピースは前と同じ並びになる
   */
  var MEET_MAX = 8191;
  function encodeV2(info, version) {
    var bits = V2.sync.slice();
    pushNumber(bits, version || 2, 4);
    pushNumber(bits, info.id, 24);
    pushNumber(bits, info.cols - 1, 3);
    pushNumber(bits, info.rows - 1, 3);
    pushNumber(bits, info.index, 6);
    pushNumber(bits, info.day, 16);
    pushNumber(bits, info.letterLength || 0, 7);
    var m = mask16(info.id, V2_UNITS * 64);
    var chunk = info.letterChunk || [];
    for (var k = 0; k < V2_UNITS; k++) {
      var u = k < chunk.length ? chunk[k] : 0;
      pushNumber(bits, (u ^ m[info.index * V2_UNITS + k]) & 0xffff, 16);
    }
    var meet = Math.round(info.meetIn || 0);
    pushNumber(bits, meet >= 1 && meet <= MEET_MAX ? meet : 0, 13);
    pushNumber(bits, crc(bits, 16, 0x1021), 16);
    return bits;
  }

  function decodeV2(bits) {
    for (var i = 0; i < 4; i++) if (bits[i] !== V2.sync[i]) return null;
    if (crc(bits.slice(0, 272), 16, 0x1021) !== readNumber(bits, 272, 16)) return null;
    var version = readNumber(bits, 4, 4);       // 版2と版3はマスの並びが同じ
    if (version !== 2 && version !== 3) return null;
    var info = {
      version: version,
      id: readNumber(bits, 8, 24),
      cols: readNumber(bits, 32, 3) + 1,
      rows: readNumber(bits, 35, 3) + 1,
      index: readNumber(bits, 38, 6),
      day: readNumber(bits, 44, 16),
      letterLength: readNumber(bits, 60, 7),
      letterChunk: [],
      meetIn: readNumber(bits, 259, 13)
    };
    var m = mask16(info.id, V2_UNITS * 64);
    for (var k = 0; k < V2_UNITS; k++) {
      info.letterChunk.push(readNumber(bits, 67 + k * 16, 16) ^ m[info.index * V2_UNITS + k]);
    }
    return info;
  }

  /* ---------- 手紙を分ける・つなぐ ---------- */

  function letterCapacity(pieces) {
    return Math.min(127, V2_UNITS * pieces);
  }

  // 1文字ずつ順番に配る（1枚目, 2枚目, … と回る）。どのピースが欠けても読めない
  function splitLetter(text, pieces) {
    var units = [];
    for (var i = 0; i < text.length; i++) units.push(text.charCodeAt(i));
    units = units.slice(0, letterCapacity(pieces));
    var last = units[units.length - 1];
    if (last >= 0xd800 && last <= 0xdbff) units.pop(); // 絵文字の途中で切らない
    var chunks = [];
    for (var p = 0; p < pieces; p++) chunks.push([]);
    units.forEach(function (u, k) { chunks[k % pieces].push(u); });
    return { length: units.length, chunks: chunks };
  }

  // chunks: 何枚目 → かけら。1枚でも欠けていれば null
  function joinLetter(length, chunks, pieces) {
    for (var p = 0; p < pieces; p++) if (!chunks[p]) return null;
    var units = [];
    for (var k = 0; k < length; k++) units.push(chunks[k % pieces][Math.floor(k / pieces)]);
    return String.fromCharCode.apply(null, units);
  }

  /* ---------- 写真を撮った日 ----------
   * 288マスに空きはないので、最後のピースの手紙のかけらの、いちばん後ろ（12個目）に入れる。
   * 手紙は 1文字目から順に配るので、ここは手紙が「12×枚数」文字ちょうどのときしか使わない。
   * 入れるのは「作った日の何日前に撮ったか」（1〜65535。0 は入っていない）。
   * 手紙の長さは変えないので、前のピースや、撮った日が分からないピースは前と同じ並びになる
   */
  var SHOT_MAX = 65535;
  function shotSlotFree(letterLength, pieces) {
    return letterLength <= V2_UNITS * pieces - 1;
  }

  // 最後のピースのかけらに、撮った日を足す（手紙がいっぱいなら足さない）
  function addShot(chunks, letterLength, pieces, shotAgo) {
    if (!(shotAgo >= 1 && shotAgo <= SHOT_MAX) || !shotSlotFree(letterLength, pieces)) return chunks;
    var last = (chunks[pieces - 1] || []).slice();
    while (last.length < V2_UNITS - 1) last.push(0);
    last[V2_UNITS - 1] = shotAgo;
    var out = chunks.slice();
    out[pieces - 1] = last;
    return out;
  }

  // 読んだピースが最後のピースなら、撮った日（作った日の何日前か）を返す。なければ 0
  function readShot(info) {
    if (!info || !info.letterChunk) return 0;
    var pieces = info.cols * info.rows;
    if (info.index !== pieces - 1 || !shotSlotFree(info.letterLength, pieces)) return 0;
    return info.letterChunk[V2_UNITS - 1] || 0;
  }

  /* ---------- 日付 ---------- */

  function dayNumber(date) {
    return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - DAY0) / 86400000);
  }

  function dayToDate(day) {
    var d = new Date(DAY0 + day * 86400000);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  function dateLabel(date) {
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return date.getFullYear() + '.' + two(date.getMonth() + 1) + '.' + two(date.getDate());
  }

  function idLabel(id) {
    return ('000000' + id.toString(16).toUpperCase()).slice(-6);
  }

  /* ---------- ジグソーの形（版3） ----------
   * となり合う辺は、片方が凸ならもう片方が凹。向きはパズルの番号から決まるので、
   * 何年たっても、どのピースからでも同じ形が作れる。外側の辺はまっすぐ。
   */
  // 辺の形：凸の幅の中心からのずれ t（-0.13〜0.13）と、外向きの高さ h（最大 0.22）。単位は L
  var KNOB = [
    [-0.13, 0], [-0.08, 0, -0.07, 0.04, -0.10, 0.09], [-0.14, 0.17, -0.08, 0.22, 0, 0.22],
    [0.08, 0.22, 0.14, 0.17, 0.10, 0.09], [0.07, 0.04, 0.08, 0, 0.13, 0]
  ];

  // kind 0 = 左右のピースのあいだ、1 = 上下のピースのあいだ。1 なら手前（左・上）のピースが凸
  function edgeSign(id, kind, at) {
    var h = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(at * 2 + kind + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h ^= h >>> 12;
    return (h & 1) ? 1 : -1;
  }

  // ピース画像の幅 W と、かけらの高さ FH から、余白・マスの大きさ・凸の大きさを出す
  function jigsawGeometry(W, FH) {
    var M = W * V3_MARGIN;
    var cw = W - 2 * M, ch = FH - 2 * M;
    return { M: M, cw: cw, ch: ch, L: Math.min(cw, ch, M / 0.26) };
  }

  // 箱（マス＋まわりの余白 M）の左上を原点にした、ピースの形
  function jigsawPath(info, cw, ch, M) {
    var L = Math.min(cw, ch, M / 0.26);
    var c = info.index % info.cols, r = Math.floor(info.index / info.cols);
    var signs = [
      r === 0 ? 0 : -edgeSign(info.id, 1, (r - 1) * info.cols + c),
      c === info.cols - 1 ? 0 : edgeSign(info.id, 0, r * info.cols + c),
      r === info.rows - 1 ? 0 : edgeSign(info.id, 1, r * info.cols + c),
      c === 0 ? 0 : -edgeSign(info.id, 0, r * info.cols + c - 1)
    ];
    var corners = [[M, M], [M + cw, M], [M + cw, M + ch], [M, M + ch]];
    var path = new Path2D();
    path.moveTo(M, M);
    for (var i = 0; i < 4; i++) {
      var a = corners[i], b = corners[(i + 1) % 4];
      var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      var dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
      var nx = dy, ny = -dx, sg = signs[i];   // 外向き
      if (sg) {
        var mx = a[0] + dx * len / 2, my = a[1] + dy * len / 2;
        var pt = function (t, h) {
          return [mx + dx * t * L + nx * h * L * sg, my + dy * t * L + ny * h * L * sg];
        };
        KNOB.forEach(function (seg) {
          if (seg.length === 2) { var p = pt(seg[0], seg[1]); path.lineTo(p[0], p[1]); return; }
          var p1 = pt(seg[0], seg[1]), p2 = pt(seg[2], seg[3]), p3 = pt(seg[4], seg[5]);
          path.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
        });
      }
      path.lineTo(b[0], b[1]);
    }
    path.closePath();
    return path;
  }

  /* ---------- 描く ---------- */

  var FONT = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';

  function drawCells(g, bits, w, bottom, rows) {
    var cell = w / CELLS;
    var top = bottom - cell * rows;
    g.fillStyle = '#1a1a1a';
    for (var r = 0; r < rows; r++) {
      for (var k = 0; k < CELLS; k++) {
        if (bits[r * CELLS + k]) {
          var x0 = Math.round(k * cell), x1 = Math.round((k + 1) * cell);
          var y0 = Math.round(top + r * cell), y1 = Math.round(top + (r + 1) * cell);
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
  }

  /*
   * ピースを1枚描く（いつも最新の版で）。
   * frag: 写真のかけら（canvas）
   * info: {id, cols, rows, index, day, letterLength, letterChunk}
   */
  function drawPiece(frag, info) {
    var w = frag.width, fh = frag.height;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = fh + Math.round(w * V2.strip);
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, c.height);
    g.drawImage(frag, 0, 0);
    drawStrip(g, w, fh, c.height, info, 2);
    return c;
  }

  /*
   * 版3：ジグソーの形のピースを1枚描く（いまはこちらを使う）。
   * img：元の写真、sx, sy, sw, sh：元の写真でのマスの位置、cellW：ピースのマスの幅(px)
   */
  function drawJigsawPiece(img, sx, sy, sw, sh, cellW, info) {
    var W = Math.round(cellW / (1 - 2 * V3_MARGIN));
    var M = W * V3_MARGIN, cw = W - 2 * M;
    var k = cw / sw;                         // 元の写真 → ピース
    var FH = Math.round(sh * k + 2 * M);
    var ch = FH - 2 * M;

    // マスのまわりも含めた写真（写真の外は白）
    var region = document.createElement('canvas');
    region.width = W;
    region.height = FH;
    var rg = region.getContext('2d');
    rg.fillStyle = '#ffffff';
    rg.fillRect(0, 0, W, FH);
    rg.imageSmoothingQuality = 'high';
    var x0 = Math.max(0, sx - M / k), y0 = Math.max(0, sy - M / k);
    var x1 = Math.min(img.naturalWidth || img.width, sx + sw + M / k);
    var y1 = Math.min(img.naturalHeight || img.height, sy + sh + M / k);
    rg.drawImage(img, x0, y0, x1 - x0, y1 - y0, M + (x0 - sx) * k, M + (y0 - sy) * k, (x1 - x0) * k, (y1 - y0) * k);

    var c = document.createElement('canvas');
    c.width = W;
    c.height = FH + Math.round(W * V2.strip);
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, c.height);
    var path = jigsawPath(info, cw, ch, M);
    g.save();
    g.clip(path);
    g.drawImage(region, 0, 0);
    g.restore();
    // 形の線より少し外まで写真をのばしておく。組み立てるときは線ちょうどで切るので、
    // 送って画像がぼやけても、つなぎ目に白いすじが出ない
    g.save();
    g.strokeStyle = g.createPattern(region, 'no-repeat');
    g.lineWidth = Math.max(4, W * 0.04);
    g.lineJoin = 'round';
    g.stroke(path);
    g.restore();
    region.width = region.height = 0;      // iPhone のメモリを早めに返す
    if (info.letterLength > 0) drawShowThrough(g, info, path, W, FH);
    drawStrip(g, W, FH, c.height, info, 3);
    return c;
  }

  /*
   * 手紙があるピースだけ：形のまわりの白い所に、裏の手紙が透けているような薄い線を描く。
   * 手紙の文字からは作らない（線から手紙を読めないように）。形の中と、組み立てで使う所には描かない
   */
  function drawShowThrough(g, info, path, W, FH) {
    var t = document.createElement('canvas');
    t.width = W;
    t.height = FH;
    var tg = t.getContext('2d');
    var seed = (info.id * 31 + info.index * 7919) % 2147483647 || 1;
    function rnd() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    var gap = W * 0.05, amp = gap * 0.28;
    tg.strokeStyle = '#e1dcd2';
    tg.lineWidth = Math.max(1.2, W * 0.0038);
    tg.lineCap = 'round';
    tg.lineJoin = 'round';
    for (var y = gap * 0.9; y < FH - gap * 0.4; y += gap) {
      var x = W * (0.04 + rnd() * 0.03), end = W * (0.9 + rnd() * 0.06);
      while (x < end) {
        // 1語ぶん：高さのちがう小さな山と輪を続けて書く（手書きの字が裏から見えている感じ）
        var n = 4 + Math.floor(rnd() * 7);
        tg.beginPath();
        tg.moveTo(x, y);
        for (var k = 0; k < n && x < end; k++) {
          var step = gap * (0.1 + rnd() * 0.12), up = amp * (0.4 + rnd() * 1.6);
          tg.bezierCurveTo(x + step * 0.1, y - up, x + step * 0.9, y - up, x + step * (0.4 + rnd() * 0.4), y);
          tg.quadraticCurveTo(x + step, y + amp * 0.3 * rnd(), x + step * 1.1, y);
          x += step;
        }
        tg.stroke();
        x += gap * (0.2 + rnd() * 0.25);
      }
    }
    // 形の中と、形の線のすぐ外（写真をのばした所）は消す
    tg.globalCompositeOperation = 'destination-out';
    tg.fill(path);
    tg.lineWidth = W * 0.07;
    tg.stroke(path);
    g.drawImage(t, 0, 0);
    t.width = t.height = 0;
  }

  // 下の白い帯（文字とマス）。版2と版3で同じ
  function drawStrip(g, w, fh, height, info, version) {
    var pad = Math.round(w * 0.045);
    var top = fh + Math.round(w * 0.032);
    g.textBaseline = 'top';

    g.fillStyle = '#595959';
    g.font = Math.round(w * 0.034) + 'px ' + FONT;
    g.textAlign = 'left';
    g.fillText('思い出パズル', pad, top);
    g.textAlign = 'right';
    g.fillText(dateLabel(dayToDate(info.day)), w - pad, top);
    g.fillText('No. ' + idLabel(info.id), w - pad, top + Math.round(w * 0.05));
    if (info.meetIn) {
      g.fillText('また会う日 ' + dateLabel(dayToDate(info.day + info.meetIn)), w - pad, top + Math.round(w * 0.09));
    }

    g.textAlign = 'left';
    g.fillStyle = '#1a1a1a';
    g.font = 'bold ' + Math.round(w * 0.058) + 'px ' + FONT;
    g.fillText((info.index + 1) + ' / ' + (info.cols * info.rows), pad, top + Math.round(w * 0.046));

    g.fillStyle = '#767676';
    g.font = Math.round(w * 0.028) + 'px ' + FONT;
    g.fillText(SITE, pad, top + Math.round(w * 0.128));

    drawCells(g, encodeV2(info, version), w, height, V2.rows);
  }

  /* ---------- 読む ---------- */

  function sampleBits(source, rows) {
    var w = source.width, h = source.height;
    var cell = w / CELLS;
    var bandTop = h - cell * rows;
    var bandH = Math.ceil(cell * rows);
    if (bandTop < 0) return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = bandH;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, bandTop, w, bandH, 0, 0, w, bandH);
    var data = g.getImageData(0, 0, w, bandH).data;
    var values = [];
    for (var r = 0; r < rows; r++) {
      for (var k = 0; k < CELLS; k++) {
        var cx = (k + 0.5) * cell, cy = (r + 0.5) * cell;
        var half = Math.max(1, cell * 0.25);
        var sum = 0, n = 0;
        for (var y = Math.floor(cy - half); y <= Math.ceil(cy + half); y++) {
          for (var x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
            if (x < 0 || y < 0 || x >= w || y >= bandH) continue;
            var p = (y * w + x) * 4;
            sum += data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
            n++;
          }
        }
        values.push(n ? sum / n : 255);
      }
    }
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    if (max - min < 60) return null;
    var mid = (min + max) / 2;
    return values.map(function (v) { return v < mid ? 1 : 0; });
  }

  /*
   * 画像（img / canvas）を読んで、ピースなら情報を返す。違えば null。
   * fragHeight：写真のかけらの高さ（この画像の大きさで）
   */
  function readPiece(source) {
    var w = source.width, h = source.height;
    if (!w || !h) return null;
    var info = null, strip = 0;

    if (h > w * V2.strip) {
      var b2 = sampleBits(source, V2.rows);
      info = b2 && decodeV2(b2);
      strip = V2.strip;
    }
    if (!info && h > w * V1.strip) {
      var b1 = sampleBits(source, V1.rows);
      info = b1 && decodeV1(b1);
      strip = V1.strip;
    }
    if (!info || info.index >= info.cols * info.rows) return null;
    info.fragHeight = Math.round(h - w * strip);
    return info;
  }

  window.PuzzleCode = {
    SITE: SITE,
    drawPiece: drawPiece,
    drawJigsawPiece: drawJigsawPiece,
    jigsawGeometry: jigsawGeometry,
    jigsawPath: jigsawPath,
    V3_MARGIN: V3_MARGIN,
    readPiece: readPiece,
    idLabel: idLabel,
    letterCapacity: letterCapacity,
    MEET_MAX: MEET_MAX,
    addShot: addShot,
    readShot: readShot,
    shotSlotFree: shotSlotFree,
    splitLetter: splitLetter,
    joinLetter: joinLetter,
    dayNumber: dayNumber,
    dayToDate: dayToDate,
    dateLabel: dateLabel
  };
})();
