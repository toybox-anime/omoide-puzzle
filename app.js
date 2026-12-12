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

  // 画面を切りかえる。スマホの「戻る」でも前の画面に戻れるよう、履歴に残す
  function show(name, fromHistory) {
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
      screens[i].hidden = screens[i].id !== 'screen-' + name;
    }
    if (!fromHistory) history.pushState({ screen: name }, '');
    window.scrollTo(0, 0);
    // 読み上げの位置も、新しい画面の見出しへ移す（キーボードで使う人も、続きから進める）
    var h = document.querySelector('#screen-' + name + ' h1');
    if (h) {
      h.setAttribute('tabindex', '-1');
      try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
    }
    if (name === 'make') drawSplit(false);   // 作ったあとに戻ってきたら、次に作る形を見せる
    if (name === 'assemble' && hand) hand.fit();
  }

  history.replaceState({ screen: 'top' }, '');
  // QRコードから来たとき（…/#assemble）は、組み立ての画面から始める。戻るとはじめの画面
  if (location.hash === '#assemble') {
    history.replaceState({ screen: 'top' }, '', location.pathname + location.search);
    setTimeout(function () { show('assemble'); }, 0);
  }
  window.addEventListener('popstate', function (e) {
    var name = (e.state && e.state.screen) || 'top';
    // 開き直したあとは写真やピースが残っていないので、はじめの画面にする
    if ((name === 'make' && !state.photo) ||
        (name === 'pieces' && !state.pieceFiles.length) ||
        (name === 'solo' && !state.solo)) name = 'top';
    show(name, true);
  });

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
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('toBlob')); }, type, quality);
    });
  }

  // 保存・送る。共有の画面が使えればそれを、なければダウンロード。
  function saveFiles(files) {
    if (navigator.canShare && navigator.share && navigator.canShare({ files: files })) {
      navigator.share({ files: files }).catch(function (err) {
        if (err && err.name === 'AbortError') return;   // 閉じただけ
        alert('保存の画面を開けませんでした。もう一度ボタンを押してください。');
      });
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
    var shot = readShotDate(file);
    loadImage(file).then(function (img) {
      state.photo = img;
      state.shotDate = null;              // 読めてから消す（読めなかったときは前の写真の日のまま）
      $('shot-note').hidden = true;
      updateLetterCount();
      state.previewId = newId();
      show('make');
      drawSplit(true);
      return shot.then(function (d) {
        if (state.photo !== img) return;
        state.shotDate = d;
        renderShotNote();
      });
    }).catch(function () {
      alert('この写真は読みこめませんでした。別の写真を選んでください。');
    });
  });

  /* ---------- 送るときのひとこと ----------
     ピースといっしょに送れる文。コピーして LINE などに貼る
     （画像と文をいっしょに共有すると、アプリによってどちらかが落ちることがあるので、分けておく） */
  function sendWordsText() {
    var m = state.made;
    var lines = ['思い出パズルのピースです。あなたの分の1枚なので、写真に保存して大事に持っていてください。'];
    if (m && m.meetIn) {
      var d = PC.dayToDate(m.day + m.meetIn);
      lines.push('また会う日は ' + d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日。');
    }
    lines.push('みんなで集まったら、ここで組み立てます。', 'https://' + PC.SITE + '/');
    return lines.join('\n');
  }

  function renderSendWords() {
    $('send-words-text').textContent = sendWordsText();
    $('send-words-done').textContent = '';
  }

  $('send-words-copy').addEventListener('click', function () {
    var text = sendWordsText();
    var done = function () { $('send-words-done').textContent = 'コピーしました'; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { copyFallback(text) && done(); });
    } else if (copyFallback(text)) done();
  });

  // 古いブラウザ向け：見えない入力欄に入れてコピーする
  function copyFallback(text) {
    var t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(t);
    return ok;
  }

  /* ---------- 写真を撮った日 ----------
     写真の中に入っている「撮った日」（Exif の DateTimeOriginal）を読む。
     入っていない・おかしいときは null（スマホの「ファイルの日付」は今日になりやすいので使わない） */
  function readShotDate(file) {
    if (!file || !file.slice || !window.DataView) return Promise.resolve(null);
    var blob = file.slice(0, 256 * 1024);
    var read = blob.arrayBuffer ? blob.arrayBuffer() : new Promise(function (ok, ng) {
      var r = new FileReader();
      r.onload = function () { ok(r.result); };
      r.onerror = ng;
      r.readAsArrayBuffer(blob);
    });
    return read.then(function (buf) { return exifDate(new DataView(buf)); }).catch(function () { return null; });
  }

  function exifDate(v) {
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
    var off = 2;
    while (off + 4 <= v.byteLength) {
      var marker = v.getUint16(off);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      var len = v.getUint16(off + 2);
      if (marker === 0xffe1 && off + 10 <= v.byteLength &&
          v.getUint32(off + 4) === 0x45786966 && v.getUint16(off + 8) === 0) {
        return tiffDate(v, off + 10, Math.min(v.byteLength, off + 2 + len));
      }
      off += 2 + len;
    }
    return null;
  }

  function tiffDate(v, t, end) {
    var little = v.getUint16(t) === 0x4949;
    function u16(p) { return v.getUint16(p, little); }
    function u32(p) { return v.getUint32(p, little); }
    function find(ifd, tag) {
      if (ifd + 2 > end) return null;
      var n = u16(ifd);
      for (var i = 0; i < n; i++) {
        var e = ifd + 2 + i * 12;
        if (e + 12 > end) return null;
        if (u16(e) === tag) return e;
      }
      return null;
    }
    var ifd0 = t + u32(t + 4);
    var ptr = find(ifd0, 0x8769);              // Exif の中身の場所
    if (!ptr) return null;
    var exif = t + u32(ptr + 8);
    var e = find(exif, 0x9003);   // 撮った日時だけ（デジタル化した日は、昔の写真を読みこんだ日になりやすいので使わない）
    if (!e || u16(e + 2) !== 2 || u32(e + 4) < 10) return null;
    var p = t + u32(e + 8);
    if (p + 10 > end) return null;
    var s = '';
    for (var k = 0; k < 10; k++) s += String.fromCharCode(v.getUint8(p + k));
    var m = /^(\d{4}):(\d{2}):(\d{2})$/.exec(s);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var date = new Date(y, mo - 1, d);
    if (date.getMonth() !== mo - 1 || date > new Date()) return null;
    return date;
  }

  function shotLabel(date) {
    return date.getFullYear() + '年' + (date.getMonth() + 1) + '月';
  }

  // 作る画面：撮った日が分かったら、そろったときに出ることを先に見せる（カメラの時計がずれていても気づける）
  function renderShotNote() {
    var box = $('shot-note');
    var d = state.shotDate;
    if (!d || PC.dayNumber(new Date()) - PC.dayNumber(d) < 1) { box.hidden = true; return; }
    box.textContent = '';
    ['この写真は', shotLabel(d) + 'に', '撮られています。', 'ピースに入れておき、', 'そろったときに出します。'].forEach(function (t) {
      var sp = document.createElement('span');
      sp.className = 'nb';
      sp.textContent = t;
      box.appendChild(sp);
    });
    box.hidden = false;
    updateLetterCount();
  }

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
      input.addEventListener('change', function () { state.people = n; updateLetterCount(); drawSplit(true); });
      label.appendChild(input);
      label.appendChild(document.createTextNode(n + '人'));
      box.appendChild(label);
    });
  })();

  /* ---------- 選んだ写真が、その場でピースに割れる ----------
   * 作るときと同じ番号で形を決めるので、見えている形のままピースになる。
   */
  var splitRun = 0;
  var smallPhoto = { img: null, canvas: null };

  function drawSplit(animate) {
    var img = state.photo;
    var cv = $('make-preview');
    if (!img || !cv.parentNode.clientWidth) return;
    var grid = gridFor(state.people, img);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var ratio = img.naturalWidth / img.naturalHeight;
    var w = Math.min(cv.parentNode.clientWidth, 360 * ratio), h = w / ratio;
    cv.style.width = Math.round(w) + 'px';
    cv.style.height = Math.round(h) + 'px';
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    var W = cv.width, H = cv.height;

    // 大きな写真を毎回描くと重いので、画面の大きさに縮めたものを使う
    if (smallPhoto.img !== img || smallPhoto.canvas.width !== W) {
      smallPhoto.img = img;
      smallPhoto.canvas = document.createElement('canvas');
      smallPhoto.canvas.width = W;
      smallPhoto.canvas.height = H;
      smallPhoto.canvas.getContext('2d').drawImage(img, 0, 0, W, H);
    }
    var photo = smallPhoto.canvas;

    var gapMax = Math.min(W / grid.cols, H / grid.rows) * 0.07;
    var pad = gapMax * (Math.max(grid.cols, grid.rows) - 1) / 2 + 1;
    var cw = (W - 2 * pad) / grid.cols, ch = (H - 2 * pad) / grid.rows;
    var M = cw * PC.V3_MARGIN / (1 - 2 * PC.V3_MARGIN);
    var g = cv.getContext('2d');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var run = ++splitRun, start = performance.now();

    function frame(now) {
      if (run !== splitRun) return;
      var t = (animate && !reduce) ? Math.min(1, (now - start) / 380) : 1;
      var gap = gapMax * (1 - Math.pow(1 - t, 3));
      g.clearRect(0, 0, W, H);
      for (var i = 0; i < grid.cols * grid.rows; i++) {
        var c = i % grid.cols, r = Math.floor(i / grid.cols);
        var ox = (c - (grid.cols - 1) / 2) * gap, oy = (r - (grid.rows - 1) / 2) * gap;
        var path = PC.jigsawPath({ id: state.previewId, cols: grid.cols, rows: grid.rows, index: i }, cw, ch, M);
        g.save();
        g.translate(pad + c * cw - M + ox, pad + r * ch - M + oy);
        g.clip(path);
        g.drawImage(photo, -(c * cw - M), -(r * ch - M), cw * grid.cols, ch * grid.rows);
        g.restore();
      }
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', function () {
    if (!$('screen-make').hidden) drawSplit(false);
  });

  /* ---------- そろったら読める手紙 ---------- */

  function updateLetterCount() {
    var cap = PC.letterCapacity(state.people);
    var box = $('letter');
    var left = cap - box.value.length;
    $('letter-count').textContent = state.people + '人なら' + cap + '文字まで。' +
      (left >= 0 ? 'あと' + left + '文字' : (-left) + '文字多いので、そのままだと最後が入りません') +
      (shotLeftOut(box.value) ? '。手紙がいっぱいなので、撮った日は入りません（' + Math.max(1, 1 - left) + '文字短くすると入ります）' : '');
  }

  // 撮った日が分かっているのに、手紙がいっぱいで入らないか（作るときと同じ分け方で確かめる）
  function shotLeftOut(text) {
    if (!state.shotDate || !state.photo || $('shot-note').hidden) return false;
    var g = gridFor(state.people, state.photo), total = g.cols * g.rows;
    return !PC.shotSlotFree(PC.splitLetter(text.trim(), total).length, total);
  }

  $('letter').addEventListener('input', updateLetterCount);
  updateLetterCount();

  // 手紙の書き出しの例。押すと手紙の頭に入る（2人でも入る長さにしてある）
  (function buildStarters() {
    var box = $('starters');
    ['10年後のみんなへ。', 'あの日のこと、覚えてる？', 'また集まれてうれしい。'].forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-button';
      b.textContent = t;
      b.addEventListener('click', function () {
        var area = $('letter');
        var now = area.value;
        area.value = now ? t + '\n' + now : t;
        area.dispatchEvent(new Event('input', { bubbles: true }));   // 文字数の表示も、打ったときと同じように変わる
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
      });
      box.appendChild(b);
    });
  })();

  // また集まる日：明日から、ピースに入れられるいちばん先の日まで
  function dateValue(d) {
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }
  (function setMeetRange() {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    $('meet-date').min = dateValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
    $('meet-date').max = dateValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() + PC.MEET_MAX));
  })();

  // 入力された日が、今日から何日先か。決めていない・おかしい日は 0
  function meetInDays() {
    var v = $('meet-date').value;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return 0;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var n = PC.dayNumber(d) - PC.dayNumber(new Date());
    return n >= 1 && n <= PC.MEET_MAX ? n : 0;
  }

  $('make-button').addEventListener('click', function () {
    var btn = this;
    if ($('meet-date').value && !meetInDays()) {
      alert('「また会う日」は、明日から' + Math.floor(PC.MEET_MAX / 365) + '年先までの日を選んでください。決めないときは、空にしてください。');
      return;
    }
    btn.disabled = true;
    btn.textContent = '作っています…';
    makePieces(state.photo, state.people, $('letter').value.trim(), meetInDays()).then(function (files) {
      state.pieceFiles = files;
      renderPieceList(files);
      offerSheet(files, state.made);
      dealVideo.offer();
      $('made-calendar').hidden = !state.made.meetIn;
      renderSendWords();
      $('pieces-title').textContent = files.length + '枚のピースができました';
      show('pieces');
    }).catch(function () {
      alert('ピースを作れませんでした。もう少し小さい写真か、少ない人数で試してください。');
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'ピースを作る';
    });
  });

  // ピースを作る（版3：ジグソーの形）
  function makePieces(img, people, letter, meetIn) {
    var grid = gridFor(people, img);
    var total = grid.cols * grid.rows;
    var sw = img.naturalWidth / grid.cols, sh = img.naturalHeight / grid.rows;
    var cellW = Math.round(Math.min(MAX_FRAG, Math.max(MIN_FRAG, sw)));
    var id = state.previewId || newId();   // 割れて見えていた形のまま作る
    state.previewId = newId();              // 同じ写真でもう一度作るときは、別のパズルにする
    var day = PC.dayNumber(new Date());
    var label = PC.idLabel(id);
    var split = PC.splitLetter(letter || '', total);
    var shotAgo = state.shotDate ? day - PC.dayNumber(state.shotDate) : 0;
    var chunks = PC.addShot(split.chunks, split.length, total, shotAgo);
    // 配る動画のために、作ったパズルを覚えておく
    state.made = { img: img, id: id, cols: grid.cols, rows: grid.rows, day: day, meetIn: meetIn || 0 };
    var jobs = [];
    for (var i = 0; i < total; i++) jobs.push(i);
    return Promise.all(jobs.map(function (i) {
      var c = i % grid.cols, r = Math.floor(i / grid.cols);
      var piece = PC.drawJigsawPiece(img, c * sw, r * sh, sw, sh, cellW, {
        id: id, cols: grid.cols, rows: grid.rows, index: i, day: day,
        letterLength: split.length, letterChunk: chunks[i], meetIn: meetIn || 0
      });
      return toBlob(piece, 'image/jpeg', 0.92).then(function (blob) {
        return new File([blob], 'omoide-puzzle-' + label + '-' + (i + 1) + 'of' + total + '.jpg', { type: 'image/jpeg' });
      });
    }));
  }

  function renderPieceList(files) {
    var list = $('piece-list');
    list.innerHTML = '';
    var walls = [];
    files.forEach(function (file, i) {
      var li = document.createElement('li');
      li.style.setProperty('--i', i);   // 1枚ずつ、配るように順番に出す
      li.style.setProperty('--tilt', ((i * 7) % 5 - 2) * 0.7 + 'deg');   // 置いたピースの小さな傾き（毎回同じ）
      var img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      img.alt = (i + 1) + '枚目のピース';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button small';
      btn.textContent = '保存・送る';
      btn.setAttribute('aria-label', (i + 1) + '枚目を保存・送る');
      btn.addEventListener('click', function () { saveFiles([file]); });
      // 待ち受け用：あとで作っておき、できたら出す
      var wall = document.createElement('button');
      wall.type = 'button';
      wall.className = 'text-button wall-button';
      wall.textContent = '待ち受け用を保存';
      wall.setAttribute('aria-label', (i + 1) + '枚目の待ち受け用を保存');
      wall.hidden = true;
      li.appendChild(img);
      li.appendChild(btn);
      li.appendChild(wall);
      list.appendChild(li);
      walls.push({ file: file, button: wall });
    });
    var run = ++wallRun;
    // 1枚ずつ順番に作る（スマホのメモリを使いすぎないように）
    walls.reduce(function (p, w) {
      return p.then(function () {
        if (run !== wallRun) return;
        return wallpaperFile(w.file).then(function (wf) {
          if (run !== wallRun || !wf) return;
          w.button.hidden = false;
          w.button.addEventListener('click', function () { saveFiles([wf]); });
        });
      });
    }, Promise.resolve()).catch(function () { /* 待ち受け用が作れなくても、ピースは使える */ });
  }

  var wallRun = 0;

  /* ---------- 待ち受け用 ----------
   * 紙の色の真ん中に自分のピースを1枚。上は時計、下はボタンが重なるので、少し下の真ん中に置く */
  var WALL_W = 1170, WALL_H = 2532;

  function wallpaperFile(pieceFile) {
    return loadImage(pieceFile).then(function (img) {
      var info = PC.readPiece(img);
      if (!info) return null;
      var c = buildWallpaper(img, info);
      return toBlob(c, 'image/jpeg', 0.9).then(function (blob) {
        c.width = c.height = 0;
        var name = pieceFile.name.replace(/\.jpg$/, '') + '-wallpaper.jpg';
        return new File([blob], name, { type: 'image/jpeg' });
      });
    });
  }

  function buildWallpaper(img, info) {
    var c = document.createElement('canvas');
    c.width = WALL_W;
    c.height = WALL_H;
    var g = c.getContext('2d');
    g.fillStyle = '#f5f0e6';
    g.fillRect(0, 0, WALL_W, WALL_H);
    var W = img.naturalWidth, fh = info.fragHeight;
    var jig = info.version === 3;
    var geo = jig ? PC.jigsawGeometry(W, fh) : { M: 0, cw: W, ch: fh };
    var boxW = geo.cw + 2 * geo.M, boxH = geo.ch + 2 * geo.M;
    var k = Math.min(WALL_W * 0.7 / boxW, WALL_H * 0.4 / boxH);
    var x = (WALL_W - boxW * k) / 2, y = WALL_H * 0.52 - boxH * k / 2;
    g.save();
    g.translate(x, y);
    g.scale(k, k);
    var path;
    if (jig) path = PC.jigsawPath(info, geo.cw, geo.ch, geo.M);
    else { path = new Path2D(); path.rect(0, 0, W, fh); }
    g.clip(path);
    var age = ageAmount(info.day);
    if (age) {
      // 色あせは、ピースの中だけにかける（まわりの紙の色は変えない）
      var t = document.createElement('canvas');
      t.width = Math.round(boxW * k);
      t.height = Math.round(boxH * k);
      var tg = t.getContext('2d');
      tg.drawImage(img, 0, 0, W, fh, 0, 0, t.width, t.height);
      agePixels(tg, 0, 0, t.width, t.height, age);
      g.drawImage(t, 0, 0, boxW, boxH);
      t.width = t.height = 0;
    } else {
      g.drawImage(img, 0, 0, W, fh, 0, 0, boxW, boxH);
    }
    g.restore();

    // 文字は、ピースの左にそろえる
    var tx = x + geo.M * k, ty = y + boxH * k + 56;
    var total = info.cols * info.rows;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillStyle = '#1a1a1a';
    g.font = 'bold 72px ' + FONT;
    g.fillText((info.index + 1) + ' / ' + total, tx, ty);
    g.fillStyle = '#595959';
    g.font = '42px ' + FONT;
    var line = '';
    if (info.meetIn) line = 'また会う日 ' + PC.dateLabel(PC.dayToDate(info.day + info.meetIn));
    else if (info.day !== undefined) line = PC.dateLabel(PC.dayToDate(info.day)) + ' に' + total + '人で分けました';
    if (line) g.fillText(line, tx, ty + 104);
    g.fillStyle = '#767676';
    g.font = '34px ' + FONT;
    g.fillText('思い出パズル', tx, ty + (line ? 170 : 104));
    return c;
  }

  /* ---------- カレンダーに入れる ----------
   * 一日じゅうの予定と、前の日の朝9時のお知らせ */
  function calendarFile(id, meetDay) {
    function ymd(d) {
      function two(n) { return (n < 10 ? '0' : '') + n; }
      return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
    }
    var start = PC.dayToDate(meetDay), end = PC.dayToDate(meetDay + 1);
    var now = new Date();
    var stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var text = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//omoide-puzzle//JA', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      'UID:omoide-' + PC.idLabel(id) + '-' + ymd(start) + '@toybox-anime.github.io',   // 予定の見分け用の名前。アドレスが変わっても同じにしておく（前に入れた予定と重ならないように）
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + ymd(start),
      'DTEND;VALUE=DATE:' + ymd(end),
      'SUMMARY:思い出パズルを持って集まる日',
      'DESCRIPTION:No. ' + PC.idLabel(id) + ' のピースを持ちよって組み立てる日 https://' + PC.SITE + '/',
      'BEGIN:VALARM', 'TRIGGER:-PT15H', 'ACTION:DISPLAY', 'DESCRIPTION:明日は、思い出パズルを持って集まる日です',
      'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', ''
    ].join('\r\n');
    return new File([text], 'omoide-puzzle-' + PC.idLabel(id) + '.ics', { type: 'text/calendar' });
  }

  // カレンダーの予定は、共有の画面ではなく、そのまま開く（スマホがカレンダーに入れるか聞いてくる）
  function openCalendar(file) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  $('save-all').addEventListener('click', function () { saveFiles(state.pieceFiles); });

  /* ---------- 全員分を1枚の一覧で保存 ----------
     作った人の控え。組み立てには使えないので、そのことも絵の中に書いておく。
     共有は押した直後でないと動かないので、先に作っておく */
  var sheetFile = null, sheetRun = 0;

  function offerSheet(files, m) {
    var run = ++sheetRun;
    sheetFile = null;
    $('save-sheet').hidden = true;
    var n = files.length;
    var cols = n <= 4 ? 2 : 3;
    var W = 1080, pad = 64, gap = 28, head = 190, foot = 110;
    var cellW = Math.floor((W - pad * 2 - gap * (cols - 1)) / cols);
    var c = null, g = null, cellH = 0;
    files.reduce(function (p, f, i) {
      return p.then(function () {
        if (run !== sheetRun) return;
        return loadImage(f).then(function (img) {
          URL.revokeObjectURL(img.src);
          if (run !== sheetRun) return;
          if (!c) {
            cellH = Math.round(cellW * img.naturalHeight / img.naturalWidth);
            var rows = Math.ceil(n / cols);
            c = document.createElement('canvas');
            c.width = W;
            c.height = head + rows * cellH + (rows - 1) * gap + foot;
            g = c.getContext('2d');
            g.fillStyle = '#f5f0e6';
            g.fillRect(0, 0, c.width, c.height);
            g.textAlign = 'left';
            g.textBaseline = 'alphabetic';
            g.fillStyle = '#1a1a1a';
            g.font = 'bold 38px ' + FONT;
            fitText(g, PC.dateLabel(PC.dayToDate(m.day)) + 'に作ったピース　' + n + '枚', W - pad * 2, pad, 92);
            g.fillStyle = '#595959';
            g.font = '26px ' + FONT;
            fitText(g, '自分の控えです。組み立てには、1枚ずつのピースの画像を使います。', W - pad * 2, pad, 142);
            g.font = '24px ' + FONT;
            fitText(g, 'No. ' + PC.idLabel(m.id) + '　思い出パズル　' + PC.SITE, W - pad * 2, pad, c.height - 46);
          }
          var x = pad + (i % cols) * (cellW + gap), y = head + Math.floor(i / cols) * (cellH + gap);
          g.drawImage(img, x, y, cellW, cellH);
        });
      });
    }, Promise.resolve()).then(function () {
      if (run !== sheetRun || !c) return;
      return toBlob(c, 'image/jpeg', 0.9).then(function (blob) {
        c.width = c.height = 0;
        if (run !== sheetRun) return;
        sheetFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(m.id) + '-all.jpg', { type: 'image/jpeg' });
        $('save-sheet').hidden = false;
      });
    }).catch(function () { /* 作れなかったときは、ボタンを出さないだけ */ });
  }

  $('qr-toggle').addEventListener('click', function () {
    var box = $('qr-box');
    box.hidden = !box.hidden;
    this.setAttribute('aria-expanded', String(!box.hidden));
  });

  $('save-sheet').addEventListener('click', function () {
    if (sheetFile) saveFiles([sheetFile]);
  });

  $('made-calendar').addEventListener('click', function () {
    var m = state.made;
    if (m && m.meetIn) openCalendar(calendarFile(m.id, m.day + m.meetIn));
  });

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
    if (state.assemble) state.assemble.run++; // 動いている演出を止める
    var a = state.assemble;
    var readable = results.filter(function (r) { return r.info; });
    var unreadable = results.length - readable.length;

    if (!a && readable.length) {
      // いちばん多いパズルを選ぶ
      var counts = {};
      readable.forEach(function (r) { counts[r.info.id] = (counts[r.info.id] || 0) + 1; });
      var best = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x]; })[0];
      var first = readable.filter(function (r) { return String(r.info.id) === best; })[0];
      var jigsaw = first.info.version === 3;
      // 版3は、かけらのまわりに余白がある。マスの大きさを出しておく
      var geo = jigsaw ? PC.jigsawGeometry(first.img.naturalWidth, first.info.fragHeight)
                       : { cw: first.img.naturalWidth, ch: first.info.fragHeight };
      a = state.assemble = {
        id: first.info.id,
        cols: first.info.cols,
        rows: first.info.rows,
        jigsaw: jigsaw,
        fragRatio: geo.ch / geo.cw,
        width: Math.min(MAX_FRAG, Math.round(geo.cw)),
        pieces: {},
        day: null,
        meetDay: null,    // また集まる日（作った日からの日数で入っている）
        shotDay: null,    // 写真を撮った日（最後のピースに入っている）
        letterLength: 0,
        letterChunks: {},
        shown: {},
        placed: {},       // 指で（または自動で）はめたピース
        run: 0,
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
        if (r.info.meetIn) a.meetDay = r.info.day + r.info.meetIn;
        var shot = PC.readShot(r.info);
        if (shot) a.shotDay = r.info.day - shot;
      }
    });
    resetVideo();
    renderMeet();
    startHand();
  }

  $('assemble-calendar').addEventListener('click', function () {
    var a = state.assemble;
    if (a && a.meetDay !== null) openCalendar(calendarFile(a.id, a.meetDay));
  });

  // 自分のピースを1枚だけ読みこんだときは、待ち受け用に保存できる
  var wallFile = null;
  function offerWallpaper(a, have, total, run) {
    var btn = $('wallpaper-save');
    btn.hidden = true;
    wallFile = null;
    if (have !== 1 || total < 2) return;
    var i = Object.keys(a.pieces)[0];
    var p = a.pieces[i];
    var info = PC.readPiece(p.img);
    if (!info) return;
    var c = buildWallpaper(p.img, info);
    toBlob(c, 'image/jpeg', 0.9).then(function (blob) {
      c.width = c.height = 0;
      if (run !== a.run) return;
      wallFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(a.id) + '-' + (Number(i) + 1) + '-wallpaper.jpg', { type: 'image/jpeg' });
      btn.hidden = false;
    }).catch(function () { /* 作れなければ出さない */ });
  }

  $('wallpaper-save').addEventListener('click', function () {
    if (wallFile) saveFiles([wallFile]);
  });

  // 約束の日まで、あと何日
  function renderMeet() {
    var a = state.assemble;
    var box = $('meet-note');
    $('assemble-calendar').hidden = true;
    if (!a || a.meetDay === null) { box.hidden = true; return; }
    var meet = PC.dayToDate(a.meetDay);
    var label = meet.getFullYear() + '年' + (meet.getMonth() + 1) + '月' + meet.getDate() + '日';
    var left = a.meetDay - PC.dayNumber(new Date());
    box.textContent = '';
    if (left > 0) {
      box.appendChild(document.createTextNode('約束の日まで'));
      var n = document.createElement('span');
      n.className = 'days';
      n.textContent = 'あと' + left + '日';
      box.appendChild(n);
      var d = document.createElement('span');
      d.className = 'meet-date';
      d.textContent = label;
      box.appendChild(d);
      $('assemble-calendar').hidden = false;
    } else if (left === 0) {
      box.textContent = '今日は、約束の日（' + label + '）です。';
    } else {
      box.textContent = '約束の日は、' + label + 'でした。';
    }
    box.hidden = false;
  }

  /* 指ではめる。まだはめていないピースを、盤の下にばらばらに出す */
  var hand = null;

  function assembleUnits(a) {
    var cw = a.width, ch = Math.round(cw * a.fragRatio);
    return { cw: cw, ch: ch, M: a.jigsaw ? cw * PC.V3_MARGIN / (1 - 2 * PC.V3_MARGIN) : 0 };
  }

  function notesText(a) {
    var msg = '';
    if (a.others) msg += '別のパズルのピースが' + a.others + '枚まじっていたので、よけました。ちがうパズルを組み立てるときは、「はじめからやり直す」を押してください。';
    if (a.unreadable) msg += 'ピースとして読めない画像が' + a.unreadable + '枚ありました（スクリーンショットや、切り取った画像は読めません）。';
    return msg;
  }

  function startHand() {
    var a = state.assemble;
    var todo = Object.keys(a.pieces).map(Number).filter(function (i) { return !a.placed[i]; });
    if (!todo.length) { stopHand(); renderAssembled(); return; }
    $('assemble-canvas').hidden = true;
    $('save-result').hidden = true;
    $('reunion').hidden = true;
    $('assemble-canvas').classList.remove('developing');
    resetFlip();
    hideStamp();
    resetNow();
    showAge(a, -1, 0);
    $('wallpaper-save').hidden = true;
    $('letter-result').hidden = true;
    $('assemble-reset').hidden = false;
    $('auto-place').hidden = false;
    // 変なところで折り返さないよう、意味のまとまりで分ける
    var st = $('assemble-status');
    st.textContent = '';
    ['ピースを指で動かして、', '上の枠にはめてください。'].forEach(function (t) {
      var sp = document.createElement('span');
      sp.className = 'nb';
      sp.textContent = t;
      st.appendChild(sp);
    });
    st.appendChild(document.createTextNode(notesText(a)));
    var canvas = $('hand-board');
    canvas.hidden = false;
    if (hand) { hand.add(todo); return; }
    var u = assembleUnits(a);
    hand = window.PuzzleBoard.create(canvas, {
      cols: a.cols, rows: a.rows, cellW: u.cw, cellH: u.ch, M: u.M,
      pathFor: function (i) {
        if (a.jigsaw) return PC.jigsawPath({ id: a.id, cols: a.cols, rows: a.rows, index: i }, u.cw, u.ch, u.M);
        var r = new Path2D();
        r.rect(0, 0, u.cw, u.ch);
        return r;
      },
      paint: function (i, g) {
        var p = a.pieces[i];
        g.drawImage(p.img, 0, 0, p.img.naturalWidth, p.fh, 0, 0, u.cw + 2 * u.M, u.ch + 2 * u.M);
      },
      pieces: todo,
      placed: a.placed,
      onPlace: function (i) { a.placed[i] = true; a.shown[i] = true; announcePlace(i, hand); },
      onDone: function () {
        // キーボードで遊んでいた人は、盤が消えても迷わないよう、画面の見出しへ戻す
        var kb = document.activeElement === canvas;
        stopHand();
        renderAssembled();
        if (kb) { var h = document.querySelector('#screen-assemble h1'); if (h) h.focus(); }
      }
    });
  }

  // 読み上げを使う人に、はまったことと残りの枚数を伝える（画面には出さない）
  function announcePlace(i, board) {
    var left = board && board.left ? board.left() : 0;
    $('board-live').textContent = (i + 1) + '枚目がはまりました。' + (left ? 'のこり' + left + '枚です。' : '');
  }

  function stopHand() {
    if (hand) hand.destroy();
    hand = null;
    $('hand-board').hidden = true;
    $('auto-place').hidden = true;
  }

  // 自動ではめる：残りのピースが、上から落ちてきてはまる
  $('auto-place').addEventListener('click', function () {
    var a = state.assemble;
    if (!a) return;
    var keys = Object.keys(a.pieces);
    var todo = keys.filter(function (i) { return !a.placed[i]; });
    // 全員のピースがそろっているときは、最後の1枚だけ残して、自分の指ではめてもらう
    if (keys.length === a.cols * a.rows && todo.length > 1) {
      var last = todo[todo.length - 1];
      todo.forEach(function (i) { if (i !== last) { a.placed[i] = true; a.shown[i] = true; } });
      stopHand();
      startHand();
      var st = $('assemble-status');
      st.textContent = '';
      ['最後の1枚は、', '自分の指ではめてください。'].forEach(function (t) {
        var sp = document.createElement('span');
        sp.className = 'nb';
        sp.textContent = t;
        st.appendChild(sp);
      });
      st.appendChild(document.createTextNode(notesText(a)));
      return;
    }
    keys.forEach(function (i) { a.placed[i] = true; });
    stopHand();
    renderAssembled();
  });

  var FONT = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';
  // 便せんの手紙の文だけ明朝体（画面の手紙とそろえる）
  var MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "Noto Serif JP", "Noto Serif CJK JP", serif';

  // 組み上がった写真を描く。alpha(i) で、はまりかけのピースの濃さを決める
  // quiet のときは「◯枚目はまだ」を書かない（動画用）
  function drawComposite(g, a, cw, ch, alpha, quiet) {
    if (a.jigsaw) { drawJigsawComposite(g, a, cw, ch, alpha, quiet); return; }
    var total = a.cols * a.rows;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cw * a.cols, ch * a.rows);
    for (var i = 0; i < total; i++) {
      var x = (i % a.cols) * cw, y = Math.floor(i / a.cols) * ch;
      var p = a.pieces[i];
      g.globalAlpha = 1;
      g.fillStyle = '#ebebeb';
      g.fillRect(x, y, cw, ch);
      var k = p ? alpha(i) : 0;
      if (k < 1 && !quiet) {
        g.fillStyle = '#767676';
        g.font = Math.round(cw * 0.07) + 'px ' + FONT;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText((i + 1) + '枚目はまだ', x + cw / 2, y + ch / 2);
      }
      if (p && k > 0) {
        g.globalAlpha = k;
        // 少し上から落ちてきて、はまる
        var drop = Math.round((1 - k) * ch * 0.06);
        g.drawImage(p.img, 0, 0, p.img.naturalWidth, p.fh, x, y - drop, cw, ch);
      }
    }
    g.globalAlpha = 1;
  }

  // 版3：ジグソーの形のピースを、形の線ちょうどで切ってはめる
  function drawJigsawComposite(g, a, cw, ch, alpha, quiet) {
    var total = a.cols * a.rows;
    var M = cw * PC.V3_MARGIN / (1 - 2 * PC.V3_MARGIN);   // この大きさでの余白
    g.globalAlpha = 1;
    g.fillStyle = '#ebebeb';
    g.fillRect(0, 0, cw * a.cols, ch * a.rows);
    // まだのところに文字（凸がとなりにはみ出すので、先に全部のマスを描く）
    for (var i = 0; i < total; i++) {
      if (quiet || (a.pieces[i] && alpha(i) >= 1)) continue;
      g.fillStyle = '#767676';
      g.font = Math.round(cw * 0.07) + 'px ' + FONT;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((i + 1) + '枚目はまだ', (i % a.cols) * cw + cw / 2, Math.floor(i / a.cols) * ch + ch / 2);
    }
    for (var j = 0; j < total; j++) {
      var p = a.pieces[j];
      var k = p ? alpha(j) : 0;
      if (!p || k <= 0) continue;
      var drop = Math.round((1 - k) * ch * 0.06);
      g.save();
      g.globalAlpha = k;
      g.translate((j % a.cols) * cw - M, Math.floor(j / a.cols) * ch - M - drop);
      var path = PC.jigsawPath({ id: a.id, cols: a.cols, rows: a.rows, index: j }, cw, ch, M);
      g.save();
      g.clip(path);
      g.drawImage(p.img, 0, 0, p.img.naturalWidth, p.fh, 0, 0, cw + 2 * M, ch + 2 * M);
      g.restore();
      // 線ちょうどで切ると、となりとのあいだに細いすじが出る。
      // ピースは線より少し外まで写真があるので、線の上をその写真でなぞって埋める
      var pat = g.createPattern(p.img, 'no-repeat');
      if (pat && pat.setTransform && window.DOMMatrix) {
        pat.setTransform(new DOMMatrix().scale((cw + 2 * M) / p.img.naturalWidth, (ch + 2 * M) / p.fh));
        g.strokeStyle = pat;
        g.lineWidth = Math.max(2, cw * 0.005);
        g.stroke(path);
      }
      g.restore();
    }
    g.globalAlpha = 1;
  }

  // 「3年2か月ぶりに」など。from, to は Date（日付だけ）
  function elapsedLabel(from, to) {
    var months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
    if (to.getDate() < from.getDate()) months--;
    var days = Math.round((to - from) / 86400000);
    if (days <= 0) return null;
    if (months < 1) return days + '日ぶりに';
    var y = Math.floor(months / 12), m = months % 12;
    return (y ? y + '年' : '') + (m ? m + 'か月' : '') + 'ぶりに';
  }

  // 「、」「。」の後ろでだけ折り返す（1文字だけ次の行に落ちないように）。改行でも区切れる
  function setPhrases(el, text) {
    el.textContent = '';
    (text.match(/[^、。\n]+[、。]?/g) || []).forEach(function (t) {
      var sp = document.createElement('span');
      sp.className = 'nb';
      sp.textContent = t;
      el.appendChild(sp);
    });
  }

  function reunionText(a, have, total) {
    if (have < total) return null;
    if (a.day === null) return { title: 'そろいました', sub: total + '枚のピースで、写真が戻りました。' };
    var from = PC.dayToDate(a.day);
    var now = new Date();
    var to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var since = elapsedLabel(from, to);
    var fromLabel = from.getFullYear() + '年' + (from.getMonth() + 1) + '月' + from.getDate() + '日';
    if (!since) return { title: 'そろいました', sub: '今日分けたピースが、' + total + '枚そろいました。' };
    return { title: since + 'そろいました', sub: fromLabel + 'に' + total + '人で分けたピースが、また集まりました。' };
  }

  // 保存・送る用の1枚：インスタント写真のような白いフチ。下のフチは広く、ひとことを書く
  var FRAME = 0.04;   // まわりのフチ（写真の幅に対して）
  var BAND = 0.16;    // 下のひとことの帯（写真の幅に対して）
  function buildShareImage(a, cw, ch, have, total) {
    var w = cw * a.cols, h = ch * a.rows;
    var f = Math.round(w * FRAME);
    var band = Math.round(Math.max(w * BAND, 140));
    var c = document.createElement('canvas');
    c.width = w + f * 2;
    c.height = f + h + band;
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.save();
    g.translate(f, f);
    drawComposite(g, a, cw, ch, function () { return 1; });
    g.restore();
    var r = reunionText(a, have, total);
    var dates = a.day !== null ? PC.dateLabel(PC.dayToDate(a.day)) + ' → ' + PC.dateLabel(new Date()) + '　' : '';
    var room = c.width - f * 2;
    if (have === total) {
      // そろった日の消印。写真のふちに少しかかるように押す
      var sr = band * 0.4;
      drawPostmark(g, c.width - f - sr * 1.05, f + h + band * 0.36, sr, new Date(), total);
      room -= sr * 2.3;
    }
    drawBand(g, f, f + h, room, band,
      r ? r.title : total + '枚のうち' + have + '枚がそろいました',
      dates + '思い出パズル　' + PC.SITE);
    return c;
  }

  /* ---------- 集まった日の消印 ----------
     郵便の消印のような丸い印。まん中の帯に日付、上に「思い出パズル」、下に人数 */
  function drawPostmark(g, cx, cy, r, date, people) {
    var ink = 'rgba(30, 90, 76, 0.86)';
    g.save();
    g.translate(cx, cy);
    g.rotate(-10 * Math.PI / 180);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = Math.max(2, r * 0.055);
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
    // まん中の帯の線（円の内側だけ）
    var band = r * 0.3, half = Math.sqrt(r * r - band * band);
    g.lineWidth = Math.max(1.5, r * 0.04);
    g.beginPath();
    g.moveTo(-half, -band); g.lineTo(half, -band);
    g.moveTo(-half, band); g.lineTo(half, band);
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var y = String(date.getFullYear()).slice(2);
    var label = y + '.' + ('0' + (date.getMonth() + 1)).slice(-2) + '.' + ('0' + date.getDate()).slice(-2);
    g.font = 'bold ' + Math.round(r * 0.36) + 'px ' + FONT;
    fitText(g, label, half * 1.8, 0, 0);
    g.font = 'bold ' + Math.round(r * 0.2) + 'px ' + FONT;
    fitText(g, '思い出パズル', r * 1.3, 0, -r * 0.6);
    g.font = Math.round(r * 0.2) + 'px ' + FONT;
    fitText(g, people + '人そろった日', r * 1.3, 0, r * 0.6);
    g.restore();
  }

  // 横はばに入りきらないときだけ、横にちぢめて書く
  function fitText(g, text, max, x, y) {
    var w = g.measureText(text).width;
    if (w <= max) { g.fillText(text, x, y); return; }
    g.save();
    g.translate(x, y);
    g.scale(max / w, 1);
    g.fillText(text, 0, 0);
    g.restore();
  }

  // 画面の写真の右下に、消印をぽんと押す
  function showStamp(a, total, run) {
    var el = $('stamp');
    var size = 360;
    el.width = el.height = size;
    var g = el.getContext('2d');
    g.clearRect(0, 0, size, size);
    drawPostmark(g, size / 2, size / 2, size * 0.46, new Date(), total);
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { el.hidden = false; return; }
    // 浮かび上がる演出が終わるころに押す
    setTimeout(function () {
      if (run !== a.run || state.assemble !== a) return;
      el.hidden = false;
      el.classList.remove('pressing');
      void el.offsetWidth;
      el.classList.add('pressing');
      if (navigator.vibrate) { try { navigator.vibrate(20); } catch (e) { /* なくてもよい */ } }
    }, 2700);
  }

  function hideStamp() {
    $('stamp').hidden = true;
    $('stamp').classList.remove('pressing');
  }

  /* ---------- 昔と今を並べる ----------
     そろった写真（あのとき）の下に、今日撮った写真を同じ形に切って並べる */
  var nowFile = null;
  function resetNow() {
    $('now-box').hidden = true;
    $('now-canvas').hidden = true;
    $('now-save').hidden = true;
    $('now-input').value = '';
    nowFile = null;
  }

  function buildThenNow(a, thenCanvas, nowImg) {
    var W = 1080, f = Math.round(W * FRAME), inner = W - f * 2;
    var ratio = thenCanvas.height / thenCanvas.width;
    var ph = Math.round(inner * ratio);
    var lab = Math.round(W * 0.075);
    var band = Math.round(Math.max(W * BAND, 140));
    var c = document.createElement('canvas');
    c.width = W;
    c.height = f + ph + lab + ph + band;
    var g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(thenCanvas, f, f, inner, ph);
    // 今の写真は、あのときと同じ形にまん中で切る
    var nw = nowImg.naturalWidth, nh = nowImg.naturalHeight;
    var sw = nw, sh = nw * ratio;
    if (sh > nh) { sh = nh; sw = nh / ratio; }
    var top2 = f + ph + lab;
    g.drawImage(nowImg, (nw - sw) / 2, (nh - sh) / 2, sw, sh, f, top2, inner, ph);
    // それぞれの写真の下に日付
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#595959';
    g.font = Math.round(lab * 0.42) + 'px ' + FONT;
    var thenLabel = a.shotDay !== null ? shotLabel(PC.dayToDate(a.shotDay)) + 'に撮った写真'
      : a.day !== null ? PC.dateLabel(PC.dayToDate(a.day)) + '　あのとき' : 'あのとき';
    g.fillText(thenLabel, f, f + ph + lab / 2);
    var total = a.cols * a.rows;
    var r = reunionText(a, total, total);
    var sr = band * 0.4;
    drawPostmark(g, W - f - sr * 1.05, top2 + ph + band * 0.36, sr, new Date(), total);
    drawBand(g, f, top2 + ph, inner - sr * 2.3, band, r ? r.title : 'そろいました',
      PC.dateLabel(new Date()) + '　今　思い出パズル　' + PC.SITE);
    return c;
  }

  $('now-input').addEventListener('change', function () {
    var a = state.assemble;
    var file = this.files && this.files[0];
    if (!a || !file) return;
    loadImage(file).then(function (img) {
      if (state.assemble !== a) return;
      var c = buildThenNow(a, $('assemble-canvas'), img);
      var view = $('now-canvas');
      view.width = c.width;
      view.height = c.height;
      view.getContext('2d').drawImage(c, 0, 0);
      view.hidden = false;
      return toBlob(c, 'image/jpeg', 0.92).then(function (blob) {
        c.width = c.height = 0;
        if (state.assemble !== a) return;
        nowFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(a.id) + '-then-now.jpg', { type: 'image/jpeg' });
        $('now-save').hidden = false;
      });
    }).catch(function () {
      alert('写真を読めませんでした。別の写真で試してください。');
    });
  });

  $('now-save').addEventListener('click', function () {
    if (nowFile) saveFiles([nowFile]);
  });

  // 白いフチの下の帯に、ひとことと小さな1行を書く。文字の左は写真の左にそろえる
  function drawBand(g, x, top, room, band, title, line) {
    var y = top + Math.round(band * 0.18);     // 写真のすぐ下から
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillStyle = '#1a1a1a';
    var big = Math.round(band * 0.24);
    g.font = 'bold ' + big + 'px ' + FONT;
    var bw = g.measureText(title).width;
    if (bw > room) g.font = 'bold ' + Math.floor(big * room / bw) + 'px ' + FONT;
    g.fillText(title, x, y);
    g.fillStyle = '#595959';
    // 横に入りきらないときは、文字を小さくする（アドレスが切れないように）
    var size = Math.round(band * 0.15);
    g.font = size + 'px ' + FONT;
    var tw = g.measureText(line).width;
    if (tw > room) g.font = Math.floor(size * room / tw) + 'px ' + FONT;
    g.fillText(line, x, y + band * 0.36);
  }

  function renderAssembled() {
    var a = state.assemble;
    // スマホの画面の大きさの上限（iPhone は約1670万画素）より十分小さくする
    // 保存用の画像は、写真＋まわりのフチ＋下の帯の大きさになる
    var limit = Math.floor(Math.sqrt(12000000 /
      ((1 + 2 * FRAME) * a.cols * (a.fragRatio * a.rows + (FRAME + BAND) * a.cols))));
    var cw = Math.min(a.width, limit), ch = Math.round(cw * a.fragRatio);
    var canvas = $('assemble-canvas');
    canvas.width = cw * a.cols;
    canvas.height = ch * a.rows;
    canvas.hidden = false;
    var g = canvas.getContext('2d');
    var total = a.cols * a.rows, have = 0;
    var fresh = [];
    for (var i = 0; i < total; i++) {
      if (!a.pieces[i]) continue;
      have++;
      if (!a.shown[i]) fresh.push(i);
    }

    $('save-result').hidden = true;
    $('assemble-reset').hidden = false;
    $('reunion').hidden = true;
    resetVideo();

    var STEP = 220, FADE = 420;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var start = performance.now();
    var run = ++a.run;

    function alphaAt(t) {
      return function (i) {
        var order = fresh.indexOf(i);
        if (order === -1) return 1;
        return Math.max(0, Math.min(1, (t - order * STEP) / FADE));
      };
    }

    function frame(now) {
      if (run !== a.run) return; // 新しいピースが足された
      var t = reduce ? Infinity : now - start;
      drawComposite(g, a, cw, ch, alphaAt(t));
      if (fresh.length && t < fresh.length * STEP + FADE) { requestAnimationFrame(frame); return; }
      fresh.forEach(function (i) { a.shown[i] = true; });
      finish();
    }

    function finish() {
      var msg = have === total
        ? ''
        : total + '枚のうち' + have + '枚がそろいました。ほかのピースは、あとから足せます。';
      $('assemble-status').textContent = msg + notesText(a);
      offerWallpaper(a, have, total, run);
      showAge(a, have, total);

      // 全部そろった瞬間：インスタント写真が現像されるように、うすい色から本当の色へ
      if (have === total && !a.developed) {
        a.developed = true;
        develop($('assemble-canvas'));
        closeSeams(a, canvas, cw, ch, run);
        showStamp(a, total, run);
      }

      var r = reunionText(a, have, total);
      if (r) {
        setPhrases($('reunion-title'), r.title.replace(/(そろいました)/, '\n$1'));
        setPhrases($('reunion-sub'), r.sub.replace(/(\d+日に)/, '$1\n'));
        // 写真を撮った日が入っていたら、その年月も
        var shotEl = $('reunion-shot');
        shotEl.hidden = a.shotDay === null;
        if (a.shotDay !== null) setPhrases(shotEl, shotLabel(PC.dayToDate(a.shotDay)) + 'に\n撮った写真です。');
        $('reunion').hidden = false;
      }
      renderLetter(have, total);
      offerFlip(a, have, total, run);

      toBlob(buildShareImage(a, cw, ch, have, total), 'image/jpeg', 0.92).then(function (blob) {
        if (run !== a.run) return;
        state.resultFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(a.id) + '.jpg', { type: 'image/jpeg' });
        $('save-result').hidden = false;
        // そろったら、組み上がっていく動画も作れる（作れるスマホだけ）
        if (have === total) { assembleVideo.offer(); $('now-box').hidden = false; }
      }).catch(function () { /* 保存用の画像が作れないときは、ボタンを出さない */ });
    }

    if (!a.developed) showAge(a, have, total);
    $('assemble-status').textContent = fresh.length ? 'ピースをはめています…' : '';
    requestAnimationFrame(frame);
  }

  /* ---------- 年月で少し色あせる ----------
     ピースを作った日から時間がたつほど、写真が少し黄ばんで、色がうすくなる。
     全部そろうと develop() で本当の色に戻る。作って1か月までは変わらない */
  function ageAmount(day) {
    if (day === null || day === undefined) return 0;
    var days = PC.dayNumber(new Date()) - day;
    if (days < 30) return 0;
    return Math.min(0.6, 0.05 + days / 365 * 0.11);
  }

  function ageFilter(k) {
    if (!k) return '';
    return 'sepia(' + k.toFixed(3) + ') saturate(' + (1 - k * 0.45).toFixed(3) + ') contrast(' +
      (1 - k * 0.18).toFixed(3) + ') brightness(' + (1 + k * 0.06).toFixed(3) + ')';
  }

  // 組み立て中の画面に、色あせをかける。そろったら外す
  function showAge(a, have, total) {
    var f = have === total ? '' : ageFilter(ageAmount(a.day));
    $('assemble-canvas').style.filter = f;
    $('hand-board').style.filter = f;
  }

  // 保存する画像にも同じ色あせを焼きこむ（canvas の filter が使えないスマホもあるので、1点ずつ計算する）
  function agePixels(g, x, y, w, h, k) {
    if (!k) return;
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.min(g.canvas.width - x, Math.ceil(w)); h = Math.min(g.canvas.height - y, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    var im = g.getImageData(x, y, w, h), d = im.data;
    var sat = 1 - k * 0.45, con = 1 - k * 0.18, bri = 1 + k * 0.06;
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], gr = d[i + 1], b = d[i + 2];
      // sepia を k だけまぜる
      var sr = r * 0.393 + gr * 0.769 + b * 0.189, sg = r * 0.349 + gr * 0.686 + b * 0.168, sb = r * 0.272 + gr * 0.534 + b * 0.131;
      r += (sr - r) * k; gr += (sg - gr) * k; b += (sb - b) * k;
      var l = r * 0.2126 + gr * 0.7152 + b * 0.0722;
      r = l + (r - l) * sat; gr = l + (gr - l) * sat; b = l + (b - l) * sat;
      d[i] = ((r - 128) * con + 128) * bri;
      d[i + 1] = ((gr - 128) * con + 128) * bri;
      d[i + 2] = ((b - 128) * con + 128) * bri;
    }
    g.putImageData(im, x, y);
  }

  function develop(el) {
    el.style.filter = '';
    el.classList.remove('developing');
    void el.offsetWidth;            // もう一度はじめから動かす
    el.classList.add('developing');
  }

  function renderLetter(have, total) {
    var a = state.assemble;
    var box = $('letter-result');
    if (!a.letterLength) { box.hidden = true; return; }
    box.hidden = false;
    var text = have === total ? PC.joinLetter(a.letterLength, a.letterChunks, total) : null;
    if (text) {
      // そろったら、手紙は写真の裏に書いてある
      box.hidden = true;
      $('photo-back-heading').textContent = a.day !== null
        ? PC.dateLabel(PC.dayToDate(a.day)) + '　ピースを作った日の手紙' : 'ピースを作った日の手紙';
      // 1文字ずつ出している途中でも、中身が同じなら書き直さない
      if ($('photo-back-text').textContent !== text) $('photo-back-text').textContent = text;
      offerLetterPaper(a, text);
    } else {
      $('letter-heading').textContent = '手紙が入っています';
      $('letter-text').textContent = '全員のピースがそろうと読めます。あと' + (total - have) + '枚です。';
    }
  }

  $('save-result').addEventListener('click', function () {
    if (state.resultFile) saveFiles([state.resultFile]);
  });

  /* ---------- すき間がすっと消える ----------
     全部そろった瞬間、ピースの境目に細いすき間を見せて、それがゆっくり閉じて1枚の写真になる */
  function closeSeams(a, canvas, cw, ch, run) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    var g = canvas.getContext('2d');
    var snap = document.createElement('canvas');
    snap.width = canvas.width;
    snap.height = canvas.height;
    snap.getContext('2d').drawImage(canvas, 0, 0);
    var M = a.jigsaw ? cw * PC.V3_MARGIN / (1 - 2 * PC.V3_MARGIN) : 0;
    var total = a.cols * a.rows;
    var paths = [];
    for (var i = 0; i < total; i++) {
      var p;
      if (a.jigsaw) p = PC.jigsawPath({ id: a.id, cols: a.cols, rows: a.rows, index: i }, cw, ch, M);
      else { p = new Path2D(); p.rect(0, 0, cw, ch); }
      paths.push({ p: p, x: (i % a.cols) * cw - M, y: Math.floor(i / a.cols) * ch - M });
    }
    var HOLD = 350, CLOSE = 1300, start = performance.now();
    var width0 = Math.max(3, cw * 0.018);
    function step(now) {
      if (run !== a.run || !snap.width) return;
      var t = Math.min(1, Math.max(0, (now - start - HOLD) / CLOSE));
      var e = 1 - Math.pow(1 - t, 3);   // さいごはゆっくり
      g.drawImage(snap, 0, 0);
      if (t < 1) {
        g.save();
        g.strokeStyle = 'rgba(255,255,255,' + (0.95 * (1 - e)).toFixed(3) + ')';
        g.lineWidth = width0 * (1 - e);
        g.lineJoin = 'round';
        paths.forEach(function (q) {
          g.setTransform(1, 0, 0, 1, q.x, q.y);
          g.stroke(q.p);
        });
        g.restore();
        requestAnimationFrame(step);
      } else {
        snap.width = snap.height = 0;
      }
    }
    step(start);
  }

  /* ---------- 写真が裏返って手紙 ----------
     手紙が入っていたら、そろって色が戻ったあと、写真がくるっと裏返る */
  function setFlipped(on) {
    if (on && state.assemble) typeLetter(state.assemble);
    var box = $('photo-flip');
    box.classList.toggle('flipped', on);
    $('photo-back').setAttribute('aria-hidden', on ? 'false' : 'true');
    $('assemble-canvas').setAttribute('aria-hidden', on ? 'true' : 'false');
    $('flip-button').textContent = on ? '写真の表にもどる' : '写真の裏を見る';
  }

  function resetFlip() {
    setFlipped(false);
    $('photo-back').hidden = true;
    $('photo-back-text').textContent = '';
    $('flip-button').hidden = true;
    $('letter-save').hidden = true;
    letterFile = null;
    letterFileText = '';
  }

  /* ---------- 手紙が1文字ずつ出てくる ----------
     はじめて裏返ったとき、書いているように1文字ずつ見せる。
     文字は最初から全部ならべて、見えなくしておくだけ（並びが動かない・読み上げでは最初から全部読める） */
  function typeLetter(a) {
    var p = $('photo-back-text');
    var text = p.textContent;
    if (!text || a.letterTyped) return;
    a.letterTyped = true;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    var chars = Array.from(text);
    p.textContent = '';
    var spans = chars.map(function (ch) {
      var s = document.createElement('span');
      s.className = 'ink';
      s.textContent = ch;
      p.appendChild(s);
      return s;
    });
    var gap = Math.max(35, Math.min(110, 5000 / chars.length));   // 長い手紙でも5秒ほどで書き終わる
    var i = 0;
    (function next() {
      if (spans[i].parentNode !== p) return;   // やり直したとき
      spans[i].classList.add('on');
      i++;
      if (i < spans.length) setTimeout(next, '、。！？\n'.indexOf(chars[i - 1]) >= 0 ? gap * 4 : gap);
    })();
  }

  /* ---------- 手紙を便せんの画像で保存 ----------
     そろって読めた手紙を、線の入った便せんの1枚にする。共有は押した直後でないと動かないので、先に作っておく */
  var letterFile = null, letterFileText = '';

  function wrapLetter(g, text, max) {
    var out = [];
    text.split('\n').forEach(function (para) {
      var line = '';
      Array.from(para).forEach(function (ch) {
        // 句読点や閉じかっこは、行の頭に来ないように前の行に残す
        if (line && g.measureText(line + ch).width > max && '、。，．！？」』）'.indexOf(ch) < 0) {
          out.push(line);
          line = ch;
        } else {
          line += ch;
        }
      });
      out.push(line);
    });
    return out;
  }

  function buildLetterPaper(a, text) {
    var W = 1080, pad = 96, size = 44, lh = 84, foot = 160;
    // 上に貼る、そろった写真の大きさ（縦長の写真は高さでおさえる）
    var u = assembleUnits(a);
    var pw = u.cw * a.cols, ph = u.ch * a.rows;
    var k = Math.min(600 / pw, 620 / ph);
    var PW = Math.round(pw * k), PH = Math.round(ph * k), b = 18, ptop = 110;
    var headY = ptop + PH + b * 2 + 110;      // 見出しの行
    var head = headY + 70;                     // 1本目の線の上
    var c = document.createElement('canvas');
    var g = c.getContext('2d');
    g.font = size + 'px ' + MINCHO;
    var lines = wrapLetter(g, text, W - pad * 2);
    var rows = Math.max(6, lines.length + 1);
    c.width = W;
    c.height = head + rows * lh + foot;
    g = c.getContext('2d');
    g.fillStyle = '#fbf8f1';
    g.fillRect(0, 0, c.width, c.height);
    drawTapedPhoto(g, a, u, k, W / 2, ptop + PH / 2 + b, PW, PH, b);
    g.strokeStyle = '#ddd5c4';
    g.lineWidth = 2;
    for (var k = 1; k <= rows; k++) {
      var ry = head + k * lh + 0.5;
      g.beginPath();
      g.moveTo(pad, ry);
      g.lineTo(W - pad, ry);
      g.stroke();
    }
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#595959';
    g.font = '30px ' + FONT;
    g.fillText((a.day !== null ? PC.dateLabel(PC.dayToDate(a.day)) + '　' : '') + 'ピースを作った日の手紙', pad, headY);
    g.fillStyle = '#1a1a1a';
    g.font = size + 'px ' + MINCHO;
    lines.forEach(function (t, j) { g.fillText(t, pad, head + (j + 1) * lh - 20); });
    g.fillStyle = '#595959';
    g.font = '26px ' + FONT;
    fitText(g, PC.dateLabel(new Date()) + 'にそろいました　No. ' + PC.idLabel(a.id) + '　思い出パズル　' + PC.SITE,
      W - pad * 2, pad, c.height - 70);
    return c;
  }

  // 白いふちのプリント写真を、少し傾けて、上の2つの角をテープでとめたように描く（影はつけない）
  function drawTapedPhoto(g, a, u, k, cx, cy, PW, PH, b) {
    g.save();
    g.translate(cx, cy);
    g.rotate(-2 * Math.PI / 180);
    g.fillStyle = '#ffffff';
    g.fillRect(-PW / 2 - b, -PH / 2 - b, PW + b * 2, PH + b * 2);
    g.strokeStyle = '#e6dfd0';
    g.lineWidth = 2;
    g.strokeRect(-PW / 2 - b, -PH / 2 - b, PW + b * 2, PH + b * 2);
    g.save();
    g.beginPath();
    g.rect(-PW / 2, -PH / 2, PW, PH);
    g.clip();
    g.translate(-PW / 2, -PH / 2);
    g.scale(k, k);
    drawComposite(g, a, u.cw, u.ch, function () { return 1; });
    g.restore();
    g.fillStyle = 'rgba(226, 214, 180, 0.8)';
    [[-1, -28], [1, 28]].forEach(function (t) {
      g.save();
      g.translate(t[0] * (PW / 2 + b - 30), -PH / 2 - b + 4);
      g.rotate(t[1] * Math.PI / 180);
      g.fillRect(-70, -20, 140, 40);
      g.restore();
    });
    g.restore();
  }

  function offerLetterPaper(a, text) {
    if (letterFileText === text) return;
    letterFileText = text;
    letterFile = null;
    $('letter-save').hidden = true;
    var c = buildLetterPaper(a, text);
    toBlob(c, 'image/jpeg', 0.92).then(function (blob) {
      c.width = c.height = 0;
      if (state.assemble !== a || letterFileText !== text) return;
      letterFile = new File([blob], 'omoide-puzzle-' + PC.idLabel(a.id) + '-letter.jpg', { type: 'image/jpeg' });
      $('letter-save').hidden = false;
    }).catch(function () { /* 作れなかったときは、ボタンを出さないだけ */ });
  }

  $('letter-save').addEventListener('click', function () {
    if (letterFile) saveFiles([letterFile]);
  });

  function offerFlip(a, have, total, run) {
    if (have !== total || !a.letterLength || !$('photo-back-text').textContent) { resetFlip(); return; }
    $('photo-back').hidden = false;
    $('flip-button').hidden = false;
    if (a.flipShown) return;
    a.flipShown = true;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;   // 動きをへらす設定なら、自分で押したときだけ裏返す
    // 浮かび上がる演出（2.6秒）とすき間が閉じるのを見てから
    setTimeout(function () {
      if (run !== a.run || state.assemble !== a) return;
      setFlipped(true);
    }, 4600);
  }

  $('flip-button').addEventListener('click', function () {
    setFlipped(!$('photo-flip').classList.contains('flipped'));
  });
  $('photo-flip').addEventListener('click', function () {
    if ($('flip-button').hidden) return;
    setFlipped(!this.classList.contains('flipped'));
  });

  $('assemble-reset').addEventListener('click', function () {
    if (state.assemble) state.assemble.run++; // 動いている演出を止める
    stopHand();
    resetVideo();
    state.assemble = null;
    $('meet-note').hidden = true;
    $('assemble-calendar').hidden = true;
    $('wallpaper-save').hidden = true;
    state.resultFile = null;
    $('assemble-canvas').hidden = true;
    $('letter-result').hidden = true;
    resetFlip();
    hideStamp();
    resetNow();
    $('reunion').hidden = true;
    $('save-result').hidden = true;
    this.hidden = true;
    $('assemble-status').textContent = '';
  });

  /* ---------- 組み上がる動画 ---------- */

  // 動画にできる形式。iPhone は mp4、ほかは mp4 か webm
  function videoType() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return null;
    if (!HTMLCanvasElement.prototype.captureStream) return null;
    // mp4 は H.264（どのSNSでも読める）を先に。720×1280 が入るレベルを指定する
    var types = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.4d0028', 'video/mp4;codecs=avc1.42e028',
      'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < types.length; i++) {
      if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    }
    return null;
  }

  // 動画のボタン・文字・録画中の絵を、画面ごとにまとめて扱う。
  // scene() は {draw(g, ms), end, name} を返す（作れないときは null）
  function videoControl(prefix, scene) {
    var job = null, file = null;
    var makeBtn = $(prefix + '-make'), status = $(prefix + '-status');
    var canvas = $(prefix + '-canvas'), saveBtn = $(prefix + '-save');

    function reset() {
      if (job) job.cancel();
      job = null;
      file = null;
      makeBtn.hidden = true;
      makeBtn.disabled = false;
      saveBtn.hidden = true;
      canvas.hidden = true;
      status.textContent = '';
    }

    makeBtn.addEventListener('click', function () {
      var type = videoType();
      var sc = type && !job ? scene() : null;
      if (!sc) return;
      makeBtn.disabled = true;
      status.textContent = '動画を作っています。数秒かかります…';
      job = recordVideo(canvas, sc, type, function (f) {
        job = null;
        canvas.hidden = true;
        if (sc.cleanup) sc.cleanup();
        if (!f) {
          makeBtn.disabled = false;
          status.textContent = '動画を作れませんでした。もう一度ためしてください。';
          return;
        }
        file = f;
        makeBtn.hidden = true;
        status.textContent = '動画ができました。';
        saveBtn.hidden = false;
      });
    });

    saveBtn.addEventListener('click', function () {
      if (file) saveFiles([file]);
    });

    return {
      reset: reset,
      // 作れるスマホだけ、ボタンを出す
      offer: function () { reset(); if (videoType()) makeBtn.hidden = false; },
      file: function () { return file; }
    };
  }

  var VW = 720, VH = 1280;   // 縦長（SNSのショート動画の形）

  // canvas に sc.draw を描きつづけて録画する。終わったら done(File か null)
  function recordVideo(canvas, sc, type, done) {
    canvas.width = VW;
    canvas.height = VH;
    canvas.hidden = false;
    var g = canvas.getContext('2d');
    var stopped = false, failed = false;
    var chunks = [];
    var stream, rec;
    try {
      sc.draw(g, 0);
      stream = canvas.captureStream(30);
      rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5000000 });
    } catch (e) {
      done(null);
      return { cancel: function () {} };
    }
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      stream.getTracks().forEach(function (tr) { tr.stop(); });
      if (failed) return;
      var base = type.split(';')[0];
      var blob = new Blob(chunks, { type: base });
      if (!blob.size) { done(null); return; }
      var ext = base === 'video/mp4' ? 'mp4' : 'webm';
      done(new File([blob], sc.name + '.' + ext, { type: base }));
    };
    rec.onerror = function () { cancel(); done(null); };

    // 画面を離れたら（別のアプリに切りかえたら）、録画が止まるので作り直す
    function onHide() {
      if (document.hidden) { cancel(); done(null); }
    }
    document.addEventListener('visibilitychange', onHide);

    function cancel() {
      if (stopped) return;
      stopped = true;
      failed = true;
      document.removeEventListener('visibilitychange', onHide);
      try { rec.stop(); } catch (e) { /* もう止まっている */ }
      if (sc.cleanup) sc.cleanup();
    }

    var start = 0;
    function frame(now) {
      if (stopped) return;
      if (!start) start = now;
      var ms = now - start;
      sc.draw(g, ms);
      if (ms < sc.end) { requestAnimationFrame(frame); return; }
      stopped = true;
      document.removeEventListener('visibilitychange', onHide);
      rec.stop();
    }
    rec.start(250);
    requestAnimationFrame(frame);
    return { cancel: cancel };
  }

  function shuffledOrder(total) {
    var order = [];
    for (var i = 0; i < total; i++) order.push(i);
    for (var j = order.length - 1; j > 0; j--) {
      var r = Math.floor(Math.random() * (j + 1));
      var t = order[j]; order[j] = order[r]; order[r] = t;
    }
    return order;
  }

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  // 白いフチの写真の置き場所（動画の中）。写真が縦長なら小さくする
  function videoCard(ratio) {
    var pw = VW * 0.8;
    var f = Math.round(pw * FRAME), band = Math.round(Math.max(pw * BAND, 140));
    var k = Math.min(1, VH * 0.8 / (pw * ratio + f + band));
    pw = Math.round(pw * k); f = Math.round(f * k); band = Math.round(band * k);
    var ph = Math.round(pw * ratio);
    var w = pw + f * 2, h = f + ph + band;
    return { x: Math.round((VW - w) / 2), y: Math.round((VH - h) / 2), w: w, h: h, f: f, pw: pw, ph: ph, band: band };
  }

  function drawPaper(g, card) {
    g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#f5f0e6';
    g.fillRect(0, 0, VW, VH);
    g.fillStyle = '#ffffff';
    g.fillRect(card.x, card.y, card.w, card.h);
  }

  // 写真を、ジグソーの形のピースの絵に切っておく（動画の大きさで）
  function cutSprites(img, cols, rows, id, pw, ph, mOf) {
    var cw = pw / cols, ch = ph / rows, M = mOf(cw, ch);
    var small = document.createElement('canvas');
    small.width = pw; small.height = ph;
    small.getContext('2d').drawImage(img, 0, 0, pw, ph);
    var sprites = [], paths = [];
    for (var i = 0; i < cols * rows; i++) {
      var c = i % cols, r = Math.floor(i / cols);
      var sp = document.createElement('canvas');
      sp.width = Math.ceil(cw + 2 * M); sp.height = Math.ceil(ch + 2 * M);
      var g = sp.getContext('2d');
      var path = PC.jigsawPath({ id: id, cols: cols, rows: rows, index: i }, cw, ch, M);
      g.save();
      g.clip(path);
      g.drawImage(small, M - c * cw, M - r * ch);
      g.restore();
      // 線ちょうどで切ると、となりとのあいだに細いすじが出るので、線の上を写真でなぞる
      var pat = g.createPattern(small, 'no-repeat');
      if (pat && pat.setTransform && window.DOMMatrix) {
        pat.setTransform(new DOMMatrix().translate(M - c * cw, M - r * ch));
        g.strokeStyle = pat;
        g.lineWidth = 1.5;
        g.stroke(path);
      }
      sprites.push(sp);
      paths.push(path);
    }
    return {
      sprites: sprites, paths: paths, small: small, cw: cw, ch: ch, M: M,
      free: function () {
        sprites.forEach(function (sp) { sp.width = sp.height = 0; });
        small.width = small.height = 0;
      }
    };
  }

  /* 組み立て：ピースが1枚ずつはまっていく */
  var assembleVideo = videoControl('assemble-video', function () {
    var a = state.assemble;
    if (!a) return null;
    var total = a.cols * a.rows;
    var pw = VW * 0.8;
    var cw = Math.floor(pw / a.cols), ch = Math.round(cw * a.fragRatio);
    var card = buildShareImage(a, cw, ch, total, total);
    var k = Math.min(1, VH * 0.8 / card.height);
    var cx = (VW - card.width * k) / 2, cy = (VH - card.height * k) / 2;
    var f = Math.round(cw * a.cols * FRAME);
    var photoH = ch * a.rows;
    var order = shuffledOrder(total);
    var START = 500, STEP = Math.max(180, Math.min(400, 3600 / total)), FADE = 450;
    var placedAt = START + (total - 1) * STEP + FADE;
    return {
      end: placedAt + 600 + 1600,   // 文字が出て、少し止まる
      name: 'omoide-puzzle-' + PC.idLabel(a.id),
      cleanup: function () { card.width = card.height = 0; },
      draw: function (g, ms) {
        g.globalAlpha = 1;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#f5f0e6';
        g.fillRect(0, 0, VW, VH);
        g.save();
        g.translate(cx, cy);
        g.scale(k, k);
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, card.width, card.height);
        g.save();
        g.translate(f, f);
        drawComposite(g, a, cw, ch, function (n) {
          return clamp01((ms - START - order.indexOf(n) * STEP) / FADE);
        }, true);
        g.restore();
        // 下の帯の文字は、そろってから出す
        var bandY = f + photoH;
        g.globalAlpha = clamp01((ms - placedAt) / 600);
        g.drawImage(card, 0, bandY, card.width, card.height - bandY, 0, bandY, card.width, card.height - bandY);
        g.restore();
        g.globalAlpha = 1;
      }
    };
  });

  function resetVideo() { assembleVideo.reset(); }

  /* ひとりで遊ぶ：組み上げたジグソーを、1枚ずつはめていく */
  var soloVideo = videoControl('solo-video', function () {
    var so = state.solo;
    if (!so || !so.time) return null;
    var img = so.img, n = so.n, total = n * n;
    var card = videoCard(img.naturalHeight / img.naturalWidth);
    var k = card.pw / img.naturalWidth;
    var cut = cutSprites(img, n, n, so.id, card.pw, card.ph, function () { return so.M * k; });
    var order = shuffledOrder(total);
    var START = 500, STEP = Math.max(150, Math.min(400, 3600 / total)), FADE = 450;
    var placedAt = START + (total - 1) * STEP + FADE;
    var px = card.x + card.f, py = card.y + card.f;
    return {
      end: placedAt + 600 + 1600,
      name: 'omoide-puzzle-solo',
      cleanup: cut.free,
      draw: function (g, ms) {
        drawPaper(g, card);
        g.fillStyle = '#ebebeb';
        g.fillRect(px, py, card.pw, card.ph);
        if (ms >= placedAt) {
          g.drawImage(cut.small, px, py);   // そろったら、つなぎ目のない写真に
        } else {
          order.forEach(function (i, o) {
            var t = clamp01((ms - START - o * STEP) / FADE);
            if (t <= 0) return;
            var drop = (1 - t) * cut.ch * 0.25;
            g.globalAlpha = t;
            g.drawImage(cut.sprites[i], px + (i % n) * cut.cw - cut.M, py + Math.floor(i / n) * cut.ch - cut.M - drop);
          });
          g.globalAlpha = 1;
        }
        g.globalAlpha = clamp01((ms - placedAt) / 600);
        drawBand(g, px, py + card.ph, card.pw, card.band,
          'ひとりで' + total + '枚、' + so.time + 'で組み上げました', '思い出パズル　' + PC.SITE);
        g.globalAlpha = 1;
      }
    };
  });

  /* ピースを作ったとき：写真が割れて、みんなに配られていく */
  var dealVideo = videoControl('deal-video', function () {
    var m = state.made;
    if (!m) return null;
    var img = m.img, total = m.cols * m.rows;
    var card = videoCard(img.naturalHeight / img.naturalWidth);
    var cut = cutSprites(img, m.cols, m.rows, m.id, card.pw, card.ph, function (cw) {
      return cw * PC.V3_MARGIN / (1 - 2 * PC.V3_MARGIN);   // 配ったピースと同じ形
    });
    var px = card.x + card.f, py = card.y + card.f;
    var order = shuffledOrder(total);
    var HOLD = 800, SPLIT = 500;                  // まず写真のまま見せて、割れる
    var START = HOLD + SPLIT + 300;
    var STEP = Math.max(180, Math.min(420, 3200 / total)), FLY = 650;
    var gone = START + (total - 1) * STEP + FLY;
    // 飛んでいく先：左右と下に、順番にふりわける
    var targets = order.map(function (i, o) {
      var side = o % 3;
      return side === 0 ? { x: -cut.cw * 1.5, y: VH * (0.3 + 0.4 * Math.random()), rot: -0.6 }
        : side === 1 ? { x: VW + cut.cw * 0.5, y: VH * (0.3 + 0.4 * Math.random()), rot: 0.6 }
        : { x: VW * (0.2 + 0.6 * Math.random()), y: VH + cut.ch, rot: 0.3 };
    });
    var title = total + '人で、1ピースずつ持っています';
    // 小さな1行は短く（また会う日があれば、それだけ）
    var line = (m.meetIn ? 'また会う日 ' + PC.dateLabel(PC.dayToDate(m.day + m.meetIn))
                         : PC.dateLabel(PC.dayToDate(m.day))) + '　思い出パズル　' + PC.SITE;
    return {
      end: gone + 600 + 1800,
      name: 'omoide-puzzle-' + PC.idLabel(m.id) + '-share',
      cleanup: cut.free,
      draw: function (g, ms) {
        drawPaper(g, card);
        g.fillStyle = '#ebebeb';
        g.fillRect(px, py, card.pw, card.ph);
        if (ms < HOLD) {
          g.drawImage(cut.small, px, py);
        } else {
          // 配ったあとの形を、うすい線で残す（集まったら、ここに戻る）
          g.strokeStyle = '#c8c8c8';
          g.lineWidth = 1.5;
          for (var i = 0; i < total; i++) {
            g.save();
            g.translate(px + (i % m.cols) * cut.cw - cut.M, py + Math.floor(i / m.cols) * cut.ch - cut.M);
            g.stroke(cut.paths[i]);
            g.restore();
          }
          var gap = clamp01((ms - HOLD) / SPLIT) * cut.cw * 0.06;   // 少しずつすきまが開く
          order.forEach(function (idx, o) {
            var c = idx % m.cols, r = Math.floor(idx / m.cols);
            var x0 = px + c * cut.cw - cut.M + (c - (m.cols - 1) / 2) * gap;
            var y0 = py + r * cut.ch - cut.M + (r - (m.rows - 1) / 2) * gap;
            var t = clamp01((ms - START - o * STEP) / FLY);
            if (t >= 1) return;
            var e = t * t;                          // だんだん速く
            var tg = targets[o];
            var x = x0 + (tg.x - x0) * e, y = y0 + (tg.y - y0) * e;
            g.save();
            g.translate(x + cut.cw / 2 + cut.M, y + cut.ch / 2 + cut.M);
            g.rotate(tg.rot * e);
            g.drawImage(cut.sprites[idx], -cut.cw / 2 - cut.M, -cut.ch / 2 - cut.M);
            g.restore();
          });
        }
        g.globalAlpha = clamp01((ms - gone) / 600);
        drawBand(g, px, py + card.ph, card.pw, card.band, title, line);
        g.globalAlpha = 1;
      }
    };
  });

  /* ---------- ひとりで遊ぶ ---------- */

  document.querySelectorAll('[data-solo]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var n = Number(btn.getAttribute('data-solo'));
      startSolo(n);
    });
  });

  var soloBoard = null;

  function startSolo(n) {
    var img = state.photo;
    var cellW = img.naturalWidth / n, cellH = img.naturalHeight / n;
    var M = Math.min(cellW, cellH) * 0.158;   // 配るピースと同じくらいの凸凹
    var id = newId();
    var started = Date.now();
    if (soloBoard) soloBoard.destroy();
    state.solo = { n: n, img: img, id: id, M: M, time: null };
    $('solo-board').classList.remove('developing');
    soloVideo.reset();
    // 変なところで折り返さないよう、意味のまとまりで分ける（「はめてくだ／さい」にならないように）
    var soloTitle = $('solo-title');
    soloTitle.textContent = '';
    ['ピースを指で動かして、', 'はめてください'].forEach(function (t) {
      var sp = document.createElement('span');
      sp.className = 'nb';
      sp.textContent = t;
      soloTitle.appendChild(sp);
    });
    $('solo-status').textContent = '';
    show('solo');   // 盤の幅を測るため、先に画面を出す
    var all = [];
    for (var i = 0; i < n * n; i++) all.push(i);
    soloBoard = window.PuzzleBoard.create($('solo-board'), {
      cols: n, rows: n, cellW: cellW, cellH: cellH, M: M,
      pathFor: function (i) { return PC.jigsawPath({ id: id, cols: n, rows: n, index: i }, cellW, cellH, M); },
      paint: function (i, g) {
        var x = (i % n) * cellW - M, y = Math.floor(i / n) * cellH - M;
        drawRegion(g, img, x, y, cellW + 2 * M, cellH + 2 * M);
      },
      pieces: all,
      onPlace: function (i) { announcePlace(i, soloBoard); },
      onDone: function () {
        var sec = Math.max(1, Math.round((Date.now() - started) / 1000));
        var time = sec < 60 ? sec + '秒' : Math.floor(sec / 60) + '分' + (sec % 60 ? sec % 60 + '秒' : '');
        $('solo-title').textContent = 'そろいました';
        $('solo-status').textContent = n * n + '枚のピースを、' + time + 'で組み上げました。';
        state.solo.time = time;
        develop($('solo-board'));
        soloVideo.offer();
      },
      drawFinal: function (g, w, h) { g.drawImage(img, 0, 0, w, h); }
    });
  }

  // 写真の一部を描く。写真の外にはみ出すところは描かない
  function drawRegion(g, img, x, y, w, h) {
    var x0 = Math.max(0, x), y0 = Math.max(0, y);
    var x1 = Math.min(img.naturalWidth, x + w), y1 = Math.min(img.naturalHeight, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    g.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0 - x, y0 - y, x1 - x0, y1 - y0);
  }

  $('solo-shuffle').addEventListener('click', function () { startSolo(state.solo.n); });

  /* ---------- ホーム画面に置く ----------
     何年か先に開くとき、URL を探さなくていいように */
  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    renderHomeTip();
  });
  window.addEventListener('appinstalled', function () {
    installEvent = null;
    $('home-tip').hidden = true;
  });

  function renderHomeTip() {
    var box = $('home-tip'), btn = $('home-install'), text = $('home-tip-text');
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
    var ua = navigator.userAgent;
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var android = /Android/.test(ua);
    box.hidden = true;
    btn.hidden = true;
    if (standalone) return;
    var lead = ['このページを', 'ホーム画面に置いておくと、', '集まる日に', 'すぐ開けます。'];
    if (installEvent) {
      btn.hidden = false;
    } else if (ios) {
      lead = lead.concat(['共有ボタンから', '「ホーム画面に追加」を', '選んでください。']);
    } else if (android) {
      lead = lead.concat(['右上のメニューから', '「ホーム画面に追加」を', '選んでください。']);
    } else return;
    // 変なところで折り返さないよう、意味のまとまりで分ける
    text.textContent = '';
    lead.forEach(function (t) {
      var sp = document.createElement('span');
      sp.className = 'nb';
      sp.textContent = t;
      text.appendChild(sp);
    });
    box.hidden = false;
  }

  $('home-install').addEventListener('click', function () {
    if (!installEvent) return;
    var e = installEvent;
    installEvent = null;
    e.prompt();
    e.userChoice.then(function () { renderHomeTip(); }).catch(function () {});
  });
  renderHomeTip();

  // 動作確認用
  window.__omoide = { state: state, makePieces: makePieces, addPieces: addPieces, loadImage: loadImage,
    ageAmount: ageAmount, buildWallpaper: buildWallpaper,
    boards: function () { return { hand: hand, solo: soloBoard }; },
    videos: function () { return { assemble: assembleVideo.file(), solo: soloVideo.file(), deal: dealVideo.file() }; } };
})();
