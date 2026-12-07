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
   *          手紙のかけら 16×12 予備13 しらべ用16
   */
  function encodeV2(info) {
    var bits = V2.sync.slice();
    pushNumber(bits, 2, 4);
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
    pushNumber(bits, 0, 13);
    pushNumber(bits, crc(bits, 16, 0x1021), 16);
    return bits;
  }

  function decodeV2(bits) {
    for (var i = 0; i < 4; i++) if (bits[i] !== V2.sync[i]) return null;
    if (crc(bits.slice(0, 272), 16, 0x1021) !== readNumber(bits, 272, 16)) return null;
    if (readNumber(bits, 4, 4) !== 2) return null;
    if (readNumber(bits, 259, 13) !== 0) return null;
    var info = {
      version: 2,
      id: readNumber(bits, 8, 24),
      cols: readNumber(bits, 32, 3) + 1,
      rows: readNumber(bits, 35, 3) + 1,
      index: readNumber(bits, 38, 6),
      day: readNumber(bits, 44, 16),
      letterLength: readNumber(bits, 60, 7),
      letterChunk: []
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
    var sh = Math.round(w * V2.strip);
    var c = document.createElement('canvas');
    c.width = w;
    c.height = fh + sh;
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, c.height);
    g.drawImage(frag, 0, 0);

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

    g.textAlign = 'left';
    g.fillStyle = '#1a1a1a';
    g.font = 'bold ' + Math.round(w * 0.058) + 'px ' + FONT;
    g.fillText((info.index + 1) + ' / ' + (info.cols * info.rows), pad, top + Math.round(w * 0.046));

    g.fillStyle = '#767676';
    g.font = Math.round(w * 0.028) + 'px ' + FONT;
    g.fillText(SITE, pad, top + Math.round(w * 0.128));

    drawCells(g, encodeV2(info), w, c.height, V2.rows);
    return c;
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
    readPiece: readPiece,
    idLabel: idLabel,
    letterCapacity: letterCapacity,
    splitLetter: splitLetter,
    joinLetter: joinLetter,
    dayNumber: dayNumber,
    dayToDate: dayToDate,
    dateLabel: dateLabel
  };
})();
