/*
 * はじめの画面の見本。1枚の写真が6人に分かれて、何年かたってまたそろうまでを、くり返し見せる。
 * 見本の写真を使うときは、.demo-tile の --tile に url("sample.jpg") を入れる（1枚の写真が6つに分かれて見える）。
 */
(function () {
  'use strict';

  var demo = document.getElementById('demo');
  if (!demo) return;
  var caption = document.getElementById('demo-caption');
  var tiles = Array.prototype.slice.call(demo.querySelectorAll('.demo-tile'));
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var timers = [];

  function at(ms, fn) { timers.push(setTimeout(fn, ms)); }

  function say(text) { caption.textContent = text; }

  function run() {
    timers.forEach(clearTimeout);
    timers = [];
    demo.classList.remove('is-apart', 'is-away');
    tiles.forEach(function (t) { t.classList.remove('home'); });
    say('1枚の写真を、6人で分ける。');

    at(1400, function () {
      demo.classList.add('is-apart');
      say('1ピースずつ、それぞれのスマホへ。');
    });
    at(3600, function () {
      demo.classList.add('is-away');
      say('3年後。');
    });
    // ばらばらの順に戻ってくる
    [3, 0, 5, 1, 4, 2].forEach(function (i, k) {
      at(4800 + k * 320, function () { tiles[i].classList.add('home'); });
    });
    at(4800 + 6 * 320 + 500, function () {
      say('3年2か月ぶりに、そろいました。');
    });
    // はじめの画面が出ているときだけ、くり返す
    at(11000, function () {
      var top = document.getElementById('screen-top');
      if (top && top.hidden) { waitForTop(); return; }
      run();
    });
  }

  function waitForTop() {
    var top = document.getElementById('screen-top');
    var obs = new MutationObserver(function () {
      if (!top.hidden) { obs.disconnect(); run(); }
    });
    obs.observe(top, { attributes: true, attributeFilter: ['hidden'] });
  }

  if (reduce) {
    say('1枚の写真を6人で分けて、何年かたって、またそろえる。');
    return;
  }

  // 画面に出ていないあいだは止める
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { timers.forEach(clearTimeout); timers = []; }
    else run();
  });
  run();
})();
