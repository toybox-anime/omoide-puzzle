/*
 * ピース画像の作り方と読み方。
 *
 * ピース1枚 = 写真のかけら + 下の白い帯。
 * 帯のいちばん下に、白黒のマス（2段×32マス）で「どのパズルの何番目か」を描く。
 * ファイルの中に情報を埋めると LINE などで送ったときに消えるので、見た目に描いておく。
 *
 * 何年たっても読めるように、形式を変えるときは VERSION を上げ、古い版の読み方も残すこと。
 */
(function () {
  'use strict';

  var VERSION = 1;
  var STRIP = 0.22;          // 帯の高さ ÷ ピースの幅
  var COLS_CELLS = 32;       // 1段のマスの数
  var ROWS_CELLS = 2;        // 段の数
  var SYNC = [1, 0, 1, 1];   // 先頭の決まった並び（ピースかどうかの目印）

  function crc8(bits) {
    var crc = 0;
    for (var i = 0; i < bits.length; i++) {
      var top = ((crc >> 7) & 1) ^ bits[i];
      crc = (crc << 1) & 0xff;
      if (top) crc ^= 0x07;
    }
    return crc;
  }

  function pushNumber(bits, value, width) {
    for (var i = width - 1; i >= 0; i--) bits.push((value >> i) & 1);
  }

  function readNumber(bits, start, width) {
    var v = 0;
    for (var i = 0; i < width; i++) v = (v << 1) | bits[start + i];
    return v;
  }

  // 64個の 0/1 にする
  function encode(info) {
    var bits = SYNC.slice();
    pushNumber(bits, VERSION, 4);
    pushNumber(bits, info.id, 24);
    pushNumber(bits, info.cols - 1, 3);
    pushNumber(bits, info.rows - 1, 3);
    pushNumber(bits, info.index, 6);
    pushNumber(bits, 0, 12); // 予備
    pushNumber(bits, crc8(bits), 8);
    return bits;
  }

  function decodeBits(bits) {
    for (var i = 0; i < SYNC.length; i++) if (bits[i] !== SYNC[i]) return null;
    var body = bits.slice(0, 56);
    if (crc8(body) !== readNumber(bits, 56, 8)) return null;
    var version = readNumber(bits, 4, 4);
    if (version !== 1) return null; // 新しい版を足したら、ここで読み分ける
    if (readNumber(bits, 44, 12) !== 0) return null;
    var info = {
      version: version,
      id: readNumber(bits, 8, 24),
      cols: readNumber(bits, 32, 3) + 1,
      rows: readNumber(bits, 35, 3) + 1,
      index: readNumber(bits, 38, 6)
    };
    if (info.index >= info.cols * info.rows) return null;
    return info;
  }

  function idLabel(id) {
    return ('000000' + id.toString(16).toUpperCase()).slice(-6);
  }

  function stripHeight(width) {
    return Math.round(width * STRIP);
  }

  /*
   * ピースを1枚描く。
   * frag: 写真のかけら（canvas）。info: {id, cols, rows, index, date}
   */
  function drawPiece(frag, info) {
    var w = frag.width;
    var fh = frag.height;
    var sh = stripHeight(w);
    var c = document.createElement('canvas');
    c.width = w;
    c.height = fh + sh;
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, c.height);
    g.drawImage(frag, 0, 0);

    // 文字
    var pad = Math.round(w * 0.045);
    var top = fh + Math.round(w * 0.035);
    var font = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
    g.textBaseline = 'top';
    g.fillStyle = '#595959';
    g.font = Math.round(w * 0.034) + 'px ' + font;
    g.textAlign = 'left';
    g.fillText('思い出パズル', pad, top);
    g.textAlign = 'right';
    g.fillText(info.date || '', w - pad, top);
    g.fillText('No. ' + idLabel(info.id), w - pad, top + Math.round(w * 0.048));

    g.textAlign = 'left';
    g.fillStyle = '#1a1a1a';
    g.font = 'bold ' + Math.round(w * 0.058) + 'px ' + font;
    g.fillText((info.index + 1) + ' / ' + (info.cols * info.rows), pad, top + Math.round(w * 0.046));

    // 白黒のマス
    var bits = encode(info);
    var cell = w / COLS_CELLS;
    var bandTop = c.height - cell * ROWS_CELLS;
    g.fillStyle = '#1a1a1a';
    for (var r = 0; r < ROWS_CELLS; r++) {
      for (var k = 0; k < COLS_CELLS; k++) {
        if (bits[r * COLS_CELLS + k]) {
          var x0 = Math.round(k * cell), x1 = Math.round((k + 1) * cell);
          var y0 = Math.round(bandTop + r * cell), y1 = Math.round(bandTop + (r + 1) * cell);
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
    return c;
  }

  /*
   * 画像（img / canvas / ImageBitmap）を読んで、ピースなら情報を返す。違えば null。
   */
  function readPiece(source) {
    var w = source.width, h = source.height;
    if (!w || !h || h <= w * STRIP) return null;
    var cell = w / COLS_CELLS;
    var bandTop = h - cell * ROWS_CELLS;
    var bandH = Math.ceil(cell * ROWS_CELLS);
    var c = document.createElement('canvas');
    c.width = w;
    c.height = bandH;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, bandTop, w, bandH, 0, 0, w, bandH);
    var data = g.getImageData(0, 0, w, bandH).data;

    var values = [];
    for (var r = 0; r < ROWS_CELLS; r++) {
      for (var k = 0; k < COLS_CELLS; k++) {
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
    var bits = values.map(function (v) { return v < mid ? 1 : 0; });
    var info = decodeBits(bits);
    if (!info) return null;
    info.fragHeight = Math.round(h - w * STRIP);
    return info;
  }

  window.PuzzleCode = {
    VERSION: VERSION,
    drawPiece: drawPiece,
    readPiece: readPiece,
    idLabel: idLabel,
    stripHeight: stripHeight
  };
})();
