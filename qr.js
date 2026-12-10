/* 思い出パズル：QRコードを描く（文字をそのまま入れる「バイト」方式、誤り訂正 L、版1〜25）
 * QR コードの決まり（JIS X 0510）どおりに、外の部品を使わずに作る。
 * QR.make(text) → { size, get(x, y) }、QR.draw(canvas, text, px) で白いフチつきで描く */
(function () {
  'use strict';
  var RS_L = [[1, 26, 19], [1, 44, 34], [1, 70, 55], [1, 100, 80], [1, 134, 108], [2, 86, 68], [2, 98, 78], [2, 121, 97], [2, 146, 116], [2, 86, 68, 2, 87, 69], [4, 101, 81], [2, 116, 92, 2, 117, 93], [4, 133, 107], [3, 145, 115, 1, 146, 116], [5, 109, 87, 1, 110, 88], [5, 122, 98, 1, 123, 99], [1, 135, 107, 5, 136, 108], [5, 150, 120, 1, 151, 121], [3, 141, 113, 4, 142, 114], [3, 135, 107, 5, 136, 108], [4, 144, 116, 4, 145, 117], [2, 139, 111, 7, 140, 112], [4, 151, 121, 5, 152, 122], [6, 147, 117, 4, 148, 118], [8, 132, 106, 4, 133, 107]];
var ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110]];

  // ガロア体 GF(256)（x^8+x^4+x^3+x^2+1）
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function rsGen(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var next = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= g[j] === 0 ? 0 : EXP[LOG[g[j]] + i];
      }
      g = next;
    }
    return g;
  }

  function rsEc(data, n) {
    var g = rsGen(n), r = data.concat(new Array(n).fill(0));
    for (var i = 0; i < data.length; i++) {
      var f = r[i];
      if (f === 0) continue;
      for (var j = 0; j < g.length; j++) if (g[j]) r[i + j] ^= EXP[LOG[g[j]] + LOG[f]];
    }
    return r.slice(data.length);
  }

  function blocksOf(v) {
    var t = RS_L[v - 1], out = [];
    for (var k = 0; k < t.length; k += 3) for (var i = 0; i < t[k]; i++) out.push({ total: t[k + 1], data: t[k + 2] });
    return out;
  }

  function utf8(text) {
    var s = unescape(encodeURIComponent(text)), b = [];
    for (var i = 0; i < s.length; i++) b.push(s.charCodeAt(i));
    return b;
  }

  function bch(value, poly) {
    var msb = function (n) { var k = 0; while (n) { k++; n >>>= 1; } return k; };
    var d = value << (msb(poly) - 1);
    while (msb(d) >= msb(poly)) d ^= poly << (msb(d) - msb(poly));
    return (value << (msb(poly) - 1)) | d;
  }

  var MASKS = [
    function (x, y) { return (x + y) % 2 === 0; },
    function (x, y) { return y % 2 === 0; },
    function (x, y) { return x % 3 === 0; },
    function (x, y) { return (x + y) % 3 === 0; },
    function (x, y) { return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0; },
    function (x, y) { return (x * y) % 2 + (x * y) % 3 === 0; },
    function (x, y) { return ((x * y) % 2 + (x * y) % 3) % 2 === 0; },
    function (x, y) { return ((x + y) % 2 + (x * y) % 3) % 2 === 0; }
  ];

  function make(text, forceMask) {
    var bytes = utf8(text);
    var v, cap;
    for (v = 1; v <= 25; v++) {
      cap = blocksOf(v).reduce(function (s, b) { return s + b.data; }, 0);
      var head = 4 + (v < 10 ? 8 : 16);
      if (head + bytes.length * 8 <= cap * 8) break;
    }
    if (v > 25) throw new Error('too long');

    // データの並び：モード(0100)・文字数・中身・終わり・埋め草
    var bits = [];
    function put(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4);
    put(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    for (var pad = 0; data.length < cap; pad++) data.push(pad % 2 ? 0x11 : 0xec);

    // ブロックに分けて誤り訂正をつけ、交互に並べる
    var blocks = blocksOf(v), dataBlocks = [], ecBlocks = [], off = 0;
    blocks.forEach(function (bl) {
      var d = data.slice(off, off + bl.data);
      off += bl.data;
      dataBlocks.push(d);
      ecBlocks.push(rsEc(d, bl.total - bl.data));
    });
    var stream = [];
    var maxD = Math.max.apply(null, dataBlocks.map(function (d) { return d.length; }));
    for (i = 0; i < maxD; i++) dataBlocks.forEach(function (d) { if (i < d.length) stream.push(d[i]); });
    for (i = 0; i < ecBlocks[0].length; i++) ecBlocks.forEach(function (e) { stream.push(e[i]); });

    var size = v * 4 + 17;
    var mod = [], fixed = [];
    for (i = 0; i < size; i++) { mod.push(new Array(size).fill(0)); fixed.push(new Array(size).fill(false)); }
    function set(x, y, on) { if (x >= 0 && y >= 0 && x < size && y < size) { mod[y][x] = on ? 1 : 0; fixed[y][x] = true; } }

    // 3つの角の四角（まわりの白い帯ごと）
    [[0, 0], [size - 7, 0], [0, size - 7]].forEach(function (p) {
      for (var dy = -1; dy <= 7; dy++) for (var dx = -1; dx <= 7; dx++) {
        var on = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 &&
          (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
        set(p[0] + dx, p[1] + dy, on);
      }
    });
    // 位置合わせの小さな四角
    var al = ALIGN[v - 1];
    al.forEach(function (ay) {
      al.forEach(function (ax) {
        if (fixed[ay][ax]) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
          set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      });
    });
    // 点線（タイミング）
    for (i = 8; i < size - 8; i++) {
      if (!fixed[6][i]) set(i, 6, i % 2 === 0);
      if (!fixed[i][6]) set(6, i, i % 2 === 0);
    }
    // 形式・版の情報の場所を先にとっておく
    set(8, size - 8, true);
    for (i = 0; i < 9; i++) { if (!fixed[8][i]) set(i, 8, false); if (!fixed[i][8]) set(8, i, false); }
    for (i = 0; i < 8; i++) { set(size - 1 - i, 8, false); set(8, size - 1 - i, false); }
    set(8, size - 8, true);
    if (v >= 7) for (i = 0; i < 18; i++) { set(Math.floor(i / 3), size - 11 + i % 3, false); set(size - 11 + i % 3, Math.floor(i / 3), false); }

    // データを右下から、2列ずつジグザグに置く
    var dataBits = [];
    stream.forEach(function (b) { for (var k = 7; k >= 0; k--) dataBits.push((b >>> k) & 1); });
    var pos = [];
    var up = true;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col = 5;
      for (var n = 0; n < size; n++) {
        var y = up ? size - 1 - n : n;
        for (var c = 0; c < 2; c++) {
          var x = col - c;
          if (!fixed[y][x]) pos.push([x, y]);
        }
      }
      up = !up;
    }

    function build(mask) {
      var m = mod.map(function (r) { return r.slice(); });
      pos.forEach(function (p, k) {
        var bit = k < dataBits.length ? dataBits[k] : 0;
        if (MASKS[mask](p[0], p[1])) bit ^= 1;
        m[p[1]][p[0]] = bit;
      });
      // 形式の情報（L = 01）
      var fmt = bch((1 << 3) | mask, 0x537) ^ 0x5412;
      for (var i = 0; i < 15; i++) {
        var on = (fmt >>> i) & 1;
        // 左上のまわり
        if (i < 6) m[i][8] = on; else if (i < 8) m[i + 1][8] = on; else m[size - 15 + i][8] = on;
        // 右上と左下
        if (i < 8) m[8][size - 1 - i] = on; else if (i < 9) m[8][15 - i - 1 + 1] = on; else m[8][15 - i - 1] = on;
      }
      m[size - 8][8] = 1;
      if (v >= 7) {
        var vi = bch(v, 0x1f25);
        for (i = 0; i < 18; i++) {
          var b = (vi >>> i) & 1;
          m[size - 11 + i % 3][Math.floor(i / 3)] = b;
          m[Math.floor(i / 3)][size - 11 + i % 3] = b;
        }
      }
      return m;
    }

    function penalty(m) {
      var p = 0, x, y, k;
      for (var t = 0; t < 2; t++) {
        for (y = 0; y < size; y++) {
          var run = 1;
          for (x = 1; x <= size; x++) {
            var a = t ? m[x - 1] && m[x - 1][y] : m[y][x - 1];
            var b = x < size ? (t ? m[x][y] : m[y][x]) : -1;
            if (b === a) run++;
            else { if (run >= 5) p += run - 2; run = 1; }
          }
        }
      }
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
        k = m[y][x] + m[y][x + 1] + m[y + 1][x] + m[y + 1][x + 1];
        if (k === 0 || k === 4) p += 3;
      }
      var pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      for (y = 0; y < size; y++) for (x = 0; x <= size - 11; x++) {
        var h1 = true, h2 = true, v1 = true, v2 = true;
        for (k = 0; k < 11; k++) {
          if (m[y][x + k] !== pat1[k]) h1 = false;
          if (m[y][x + k] !== pat2[k]) h2 = false;
          if (m[x + k][y] !== pat1[k]) v1 = false;
          if (m[x + k][y] !== pat2[k]) v2 = false;
        }
        p += 40 * (h1 + h2 + v1 + v2);
      }
      var dark = 0;
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) dark += m[y][x];
      p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return p;
    }

    var best = null, bestP = Infinity, bestMask = 0;
    for (var mk = 0; mk < 8; mk++) {
      if (forceMask !== undefined && mk !== forceMask) continue;
      var mm = build(mk), pp = penalty(mm);
      if (pp < bestP) { best = mm; bestP = pp; bestMask = mk; }
    }
    return { size: size, version: v, mask: bestMask, get: function (x, y) { return best[y][x] === 1; } };
  }

  // 白いフチ（4マス）つきで、1マス px ドットで描く
  function draw(canvas, text, px) {
    var q = make(text), n = q.size + 8;
    px = px || Math.max(2, Math.floor(320 / n));
    canvas.width = canvas.height = n * px;
    var g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, n * px, n * px);
    g.fillStyle = '#000';
    for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) {
      if (q.get(x, y)) g.fillRect((x + 4) * px, (y + 4) * px, px, px);
    }
    return q;
  }

  window.QR = { make: make, draw: draw };
})();
