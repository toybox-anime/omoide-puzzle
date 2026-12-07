(function () {
  'use strict';

  var PC = window.PuzzleCode;

  // 人数 → [長い辺のマス, 短い辺のマス]
  var GRIDS = { 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3], 12: [4, 3] };
  var PEOPLE = [2, 3, 4, 6, 8, 9, 12];
  var MIN_FRAG = 720, MAX_FRAG = 1080;

  var state = {
    photo: null,        // HTMLImageElement
    people: 4,
    pieceFiles: [],     // File[]
    assemble: null,     // {id, cols, rows, fragRatio, pieces: {index: img}, others, unreadable}
    resultFile: null,
    solo: null
  };

  function $(id) { return document.getElementById(id); }

  function show(name) {
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].id !== 'screen-' + name;
    }
    window.scrollTo(0, 0);
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('read')); };
      img.src = url;
    });
  }

  function toBlob(canvas, type, quality) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, type, quality); });
  }

  // 保存・送る。共有の画面が使えればそれを、なければダウンロード。
  function saveFiles(files) {
    if (navigator.canShare && navigator.share && navigator.canShare({ files: files })) {
      navigator.share({ files: files }).catch(function () { /* 閉じただけ */ });
      return;
    }
    files.forEach(function (f, i) {
      setTimeout(function () {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(f);
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
  }

  /* ---------- 写真をマスに切る ---------- */

  function gridFor(count, img) {
    var g = GRIDS[count];
    var landscape = img.naturalWidth >= img.naturalHeight;
    return landscape ? { cols: g[0], rows: g[1] } : { cols: g[1], rows: g[0] };
  }

  // 写真を cols×rows に切った canvas の配列を返す
  function cutPhoto(img, cols, rows) {
    var srcFragW = img.naturalWidth / cols;
    var srcFragH = img.naturalHeight / rows;
    var fragW = Math.round(Math.min(MAX_FRAG, Math.max(MIN_FRAG, srcFragW)));
    var fragH = Math.round(srcFragH * fragW / srcFragW);
    var frags = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var cv = document.createElement('canvas');
        cv.width = fragW;
        cv.height = fragH;
        var g = cv.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, c * srcFragW, r * srcFragH, srcFragW, srcFragH, 0, 0, fragW, fragH);
        frags.push(cv);
      }
    }
    return frags;
  }

  function newId() {
    var a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] & 0xffffff;
  }

  /* ---------- はじめ ---------- */

  $('photo-input').addEventListener('change', function (e) {
    var file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    loadImage(file).then(function (img) {
      state.photo = img;
      $('make-preview').src = img.src;
      show('make');
    }).catch(function () {
      alert('この写真は読みこめませんでした。別の写真を選んでください。');
    });
  });

  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) show(go.getAttribute('data-go'));
  });

  /* ---------- 人数を選ぶ ---------- */

  (function buildChoices() {
    var box = $('people-choices');
    PEOPLE.forEach(function (n) {
      var label = document.createElement('label');
      label.className = 'choice';
      var input = document.createElement('input');
      input.type = 'radio';
      input.name = 'people';
      input.value = n;
      if (n === state.people) input.checked = true;
      input.addEventListener('change', function () { state.people = n; updateLetterCount(); });
      label.appendChild(input);
      label.appendChild(document.createTextNode(n + '人'));
      box.appendChild(label);
    });
  })();

  /* ---------- そろったら読める手紙 ---------- */

  function updateLetterCount() {
    var cap = PC.letterCapacity(state.people);
    var box = $('letter');
    box.maxLength = cap;
    if (box.value.length > cap) box.value = box.value.slice(0, cap);
    $('letter-count').textContent = state.people + '人なら' + cap + '文字まで。あと' + (cap - box.value.length) + '文字';
  }

  $('letter').addEventListener('input', updateLetterCount);
  updateLetterCount();

  $('make-button').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    btn.textContent = '作っています…';
    makePieces(state.photo, state.people, $('letter').value.trim()).then(function (files) {
      state.pieceFiles = files;
      renderPieceList(files);
      $('pieces-title').textContent = files.length + '枚のピースができました';
      show('pieces');
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'ピースを作る';
    });
  });

  function makePieces(img, people, letter) {
    var grid = gridFor(people, img);
    var frags = cutPhoto(img, grid.cols, grid.rows);
    var id = newId();
    var day = PC.dayNumber(new Date());
    var label = PC.idLabel(id);
    var split = PC.splitLetter(letter || '', frags.length);
    return Promise.all(frags.map(function (frag, i) {
      var piece = PC.drawPiece(frag, {
        id: id, cols: grid.cols, rows: grid.rows, index: i, day: day,
        letterLength: split.length, letterChunk: split.chunks[i]
      });
      return toBlob(piece, 'image/jpeg', 0.92).then(function (blob) {
        return new File([blob], 'omoide-puzzle-' + label + '-' + (i + 1) + 'of' + frags.length + '.jpg', { type: 'image/jpeg' });
      });
    }));
  }

  function renderPieceList(files) {
    var list = $('piece-list');
    list.innerHTML = '';
    files.forEach(function (file, i) {
      var li = document.createElement('li');
      var img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      img.alt = (i + 1) + '枚目のピース';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button small';
      btn.textContent = (i + 1) + '枚目を保存・送る';
      btn.addEventListener('click', function () { saveFiles([file]); });
      li.appendChild(img);
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  $('save-all').addEventListener('click', function () { saveFiles(state.pieceFiles); });

  /* ---------- 組み立てる ---------- */

  $('piece-input').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files);
    e.target.value = '';
    if (!files.length) return;
    $('assemble-status').textContent = '読みこんでいます…';
    Promise.all(files.map(function (f) {
      return loadImage(f).then(function (img) {
        return { img: img, info: PC.readPiece(img) };
      }).catch(function () { return { img: null, info: null }; });
    })).then(addPieces);
  });

  function addPieces(results) {
    var a = state.assemble;
    var readable = results.filter(function (r) { return r.info; });
    var unreadable = results.length - readable.length;

    if (!a && readable.length) {
      // いちばん多いパズルを選ぶ
      var counts = {};
      readable.forEach(function (r) { counts[r.info.id] = (counts[r.info.id] || 0) + 1; });
      var best = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x]; })[0];
      var first = readable.filter(function (r) { return String(r.info.id) === best; })[0];
      a = state.assemble = {
        id: first.info.id,
        cols: first.info.cols,
        rows: first.info.rows,
        fragRatio: first.info.fragHeight / first.img.naturalWidth,
        width: Math.min(MAX_FRAG, first.img.naturalWidth),
        pieces: {},
        day: null,
        letterLength: 0,
        letterChunks: {},
        others: 0,
        unreadable: 0
      };
    }
    if (!a) {
      $('assemble-status').textContent = 'ピースとして読める画像がありませんでした。思い出パズルで作ったピースの画像を、切り取らずにそのまま選んでください。';
      return;
    }
    a.unreadable += unreadable;
    readable.forEach(function (r) {
      if (r.info.id !== a.id) { a.others++; return; }
      a.pieces[r.info.index] = { img: r.img, fh: r.info.fragHeight };
      if (r.info.version >= 2) {
        a.day = r.info.day;
        a.letterLength = r.info.letterLength;
        a.letterChunks[r.info.index] = r.info.letterChunk;
      }
    });
    renderAssembled();
  }

  function renderAssembled() {
    var a = state.assemble;
    var cw = a.width, ch = Math.round(cw * a.fragRatio);
    var canvas = $('assemble-canvas');
    canvas.width = cw * a.cols;
    canvas.height = ch * a.rows;
    var g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    var total = a.cols * a.rows, have = 0;
    for (var i = 0; i < total; i++) {
      var x = (i % a.cols) * cw, y = Math.floor(i / a.cols) * ch;
      var p = a.pieces[i];
      if (p) {
        have++;
        g.drawImage(p.img, 0, 0, p.img.naturalWidth, p.fh, x, y, cw, ch);
      } else {
        g.fillStyle = '#ebebeb';
        g.fillRect(x, y, cw, ch);
        g.fillStyle = '#767676';
        g.font = Math.round(cw * 0.07) + 'px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText((i + 1) + '枚目はまだ', x + cw / 2, y + ch / 2);
      }
    }
    canvas.hidden = false;

    var msg = have === total
      ? '全部そろいました。' + total + '枚のピースで写真が戻りました。'
      : total + '枚のうち' + have + '枚がそろいました。ほかのピースは、あとから足せます。';
    if (a.others) msg += '別のパズルのピースが' + a.others + '枚まじっていたので、よけました。';
    if (a.unreadable) msg += 'ピースとして読めない画像が' + a.unreadable + '枚ありました（スクリーンショットや、切り取った画像は読めません）。';
    $('assemble-status').textContent = msg;
    renderLetter(have, total);

    $('save-result').hidden = true;
    $('assemble-reset').hidden = false;
    toBlob(canvas, 'image/jpeg', 0.92).then(function (blob) {
      state.resultFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(a.id) + '.jpg', { type: 'image/jpeg' });
      $('save-result').hidden = false;
    });
  }

  function renderLetter(have, total) {
    var a = state.assemble;
    var box = $('letter-result');
    if (!a.letterLength) { box.hidden = true; return; }
    box.hidden = false;
    var text = have === total ? PC.joinLetter(a.letterLength, a.letterChunks, total) : null;
    if (text) {
      $('letter-heading').textContent = 'ピースを作った日の手紙';
      $('letter-text').textContent = text;
    } else {
      $('letter-heading').textContent = '手紙が入っています';
      $('letter-text').textContent = '全員のピースがそろうと読めます。あと' + (total - have) + '枚です。';
    }
  }

  $('save-result').addEventListener('click', function () {
    if (state.resultFile) saveFiles([state.resultFile]);
  });

  $('assemble-reset').addEventListener('click', function () {
    state.assemble = null;
    state.resultFile = null;
    $('assemble-canvas').hidden = true;
    $('letter-result').hidden = true;
    $('save-result').hidden = true;
    this.hidden = true;
    $('assemble-status').textContent = '';
  });

  /* ---------- ひとりで遊ぶ ---------- */

  document.querySelectorAll('[data-solo]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var n = Number(btn.getAttribute('data-solo'));
      startSolo(n);
    });
  });

  function startSolo(n) {
    var img = state.photo;
    var frags = cutPhoto(img, n, n);
    var urls = frags.map(function (f) { return f.toDataURL('image/jpeg', 0.9); });
    state.solo = { n: n, urls: urls, order: shuffled(n * n), picked: -1, moves: 0 };
    var board = $('solo-board');
    board.style.gridTemplateColumns = 'repeat(' + n + ', 1fr)';
    board.style.aspectRatio = img.naturalWidth + ' / ' + img.naturalHeight;
    $('solo-title').textContent = '2つ選ぶと入れかわります';
    $('solo-status').textContent = '';
    renderSolo();
    show('solo');
  }

  function shuffled(count) {
    var a = [];
    for (var i = 0; i < count; i++) a.push(i);
    do {
      for (var j = a.length - 1; j > 0; j--) {
        var k = Math.floor(Math.random() * (j + 1));
        var t = a[j]; a[j] = a[k]; a[k] = t;
      }
    } while (isSolved(a));
    return a;
  }

  function isSolved(order) {
    for (var i = 0; i < order.length; i++) if (order[i] !== i) return false;
    return true;
  }

  function renderSolo() {
    var s = state.solo;
    var board = $('solo-board');
    board.innerHTML = '';
    var done = isSolved(s.order);
    board.classList.toggle('done', done);
    s.order.forEach(function (pieceIndex, slot) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile' + (slot === s.picked ? ' picked' : '');
      b.setAttribute('aria-label', (slot + 1) + '番目の場所');
      b.disabled = done;
      var im = document.createElement('img');
      im.src = s.urls[pieceIndex];
      im.alt = '';
      b.appendChild(im);
      b.addEventListener('click', function () { pickTile(slot); });
      board.appendChild(b);
    });
    if (done) {
      $('solo-title').textContent = 'そろいました';
      $('solo-status').textContent = s.moves + '回の入れかえで完成しました。';
    }
  }

  function pickTile(slot) {
    var s = state.solo;
    if (s.picked === -1) {
      s.picked = slot;
    } else if (s.picked === slot) {
      s.picked = -1;
    } else {
      var t = s.order[slot]; s.order[slot] = s.order[s.picked]; s.order[s.picked] = t;
      s.picked = -1;
      s.moves++;
    }
    renderSolo();
  }

  $('solo-shuffle').addEventListener('click', function () { startSolo(state.solo.n); });

  // 動作確認用
  window.__omoide = { state: state, makePieces: makePieces, addPieces: addPieces, loadImage: loadImage };
})();
