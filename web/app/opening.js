// The opening: what's seen while Axdio starts. The valley from the update screen (windows/src/scene.js), drawn as a few
// still layers that only move and fade, which the browser does by itself: it stays smooth while the player is busy
// starting. The sky is the listener's own hour, and the house lights a window for each thing that's really ready.
// Runs where its <script> stands in the page and puts the picture there. The player then says how far it is:
//   AXOpening.step(1..4), .say(text), .done(then)       .picture(w, h): the scene as one SVG (iPhone launch picture)
// The Windows app has a copy of this file (windows/src/opening.js; a test keeps them the same) for a slow server.
(function () {
  'use strict';
  if (window.AXOpening) return;
  var get = function (k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hour = window.AXHour != null ? window.AXHour : new Date().getHours() + new Date().getMinutes() / 60;

  // sky: top, middle, low, horizon. hills: far to near, then the pines before them. mist, light on the clouds, stars, aurora.
  var HOURS = {
    night: { sky: ['#04060f', '#0a1428', '#142a42', '#21465a'], hills: ['#1b3a4c', '#142c3e', '#0e202f', '#0a1722', '#050b12'], wood: ['#112838', '#0b1a27', '#060f18', '#03070c'], mist: '#3f7583', cloud: '#38577a', stars: 1, aurora: 1, wall: '#0b1119', roof: '#05080d' },
    dawn: { sky: ['#2b3464', '#6b5688', '#d28790', '#ffcf9f'], hills: ['#cf9390', '#a06e84', '#6f4c6c', '#4a3350', '#241a2e'], wood: ['#8a5f78', '#5d405e', '#382840', '#1a1322'], mist: '#ffc9a4', cloud: '#ffb9a2', stars: .25, aurora: 0, wall: '#33253a', roof: '#1c1424', sun: ['#fff1d2', 712, 676, 1] },
    day: { sky: ['#2f5f86', '#5288a4', '#8db7bd', '#dbe3d0'], hills: ['#8fb1b0', '#668e8f', '#446b6c', '#2d4f4f', '#142a2c'], wood: ['#53797b', '#365a5b', '#1f3f40', '#0d2022'], mist: '#e3ecdc', cloud: '#f3f3e6', stars: 0, aurora: 0, wall: '#26393a', roof: '#142526', sun: ['#fffbe8', 1236, 318, .7] },
    dusk: { sky: ['#141a3e', '#41386e', '#9c5b80', '#f0976f'], hills: ['#8d5876', '#653f65', '#432d51', '#2b1f3c', '#130e20'], wood: ['#54365a', '#372645', '#20172f', '#0c0916'], mist: '#e58b7b', cloud: '#e0808a', stars: .55, aurora: 0, wall: '#21182e', roof: '#110c1b', sun: ['#ffd9a8', 868, 700, .9] },
  };
  var name = hour < 5 || hour >= 21 ? 'night' : hour < 9 ? 'dawn' : hour < 17 ? 'day' : 'dusk';
  var greeting = hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning.' : hour < 17 ? 'Good afternoon.' : 'Good evening.';

  // ---------- Drawing (the same valley every time) ----------
  function rng(s) { return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  function f(n) { return Math.round(n * 10) / 10; }
  function wave(x, s) { return Math.sin(x * .0041 + s) * .55 + Math.sin(x * .0093 + s * 2.3) * .28 + Math.sin(x * .021 + s * 4.1) * .12 + Math.sin(x * .057 + s * 1.7) * .035; }
  function line(y) { var d = ''; for (var x = -100; x <= 1700; x += 20) d += (d ? 'L' : 'M') + x + ' ' + f(y(x)); return d + 'L1700 1040L-100 1040Z'; }
  // A spruce: ragged branches, no two alike.
  function pine(x, y, h, r) {
    var n = Math.max(5, Math.round(h / 9)), L = [], R = [], w = h * (.15 + r() * .05), i, k, o;
    for (i = 0; i < n; i++) {
      k = (i + 1) / n; o = w * Math.pow(k, .86);
      L.push(f(x - o * (.82 + r() * .36)) + ' ' + f(y - h * (1 - k) + r() * h * .012), f(x - o * .52) + ' ' + f(y - h * (1 - k) - h * .012));
      R.push(f(x + o * (.82 + r() * .36)) + ' ' + f(y - h * (1 - k) + r() * h * .012), f(x + o * .52) + ' ' + f(y - h * (1 - k) - h * .012));
    }
    return 'M' + f(x) + ' ' + f(y - h) + 'L' + L.join('L') + 'L' + f(x - h * .012) + ' ' + f(y + 5) + 'L' + f(x + h * .012) + ' ' + f(y + 5) + 'L' + R.reverse().reduce(function (a, p, i) { return a.concat(p); }, []).join('L') + 'Z';
  }
  function wood(y, seed, gap, size, clear) {
    var r = rng(seed), d = '', x = -90;
    while (x < 1690) {
      var thick = .5 + .5 * Math.sin(x * .0118 + seed) * Math.cos(x * .0047 + seed * 1.9), away = Math.abs(x - 800);
      if (thick > .34 && away > clear) d += pine(x, y(x) + 3, size * (.42 + r() * .66) * (.6 + thick * .55), r); else r();
      x += gap * (.35 + r() * 1.25) * (thick > .62 ? .72 : 1.35);
    }
    return d;
  }
  var ground = [
    function (x) { return 664 + wave(x, 1.2) * 46; },
    function (x) { return 704 + wave(x, 3.7) * 40; },
    function (x) { return 752 + wave(x, 5.9) * 36; },
    function (x) { var u = (x - 800) / 330; return 852 + wave(x, 2.2) * 16 - 92 * Math.exp(-u * u) - 16 * wave(x, 2.2) * Math.exp(-u * u * 5); },
    function (x) { var u = (x - 800) / 420; return 918 + wave(x, 8.1) * 24 + 46 * Math.exp(-u * u); },
  ];
  var T = null;
  function trees() { return T || (T = [wood(ground[1], 7, 17, 25, 0), wood(ground[2], 23, 25, 48, 40), wood(ground[3], 41, 42, 98, 150), wood(ground[4], 11, 66, 235, 250)]); }
  var id = 'axo';
  function hill(i, p) {
    var g = id + 'h' + i, top = [610, 655, 705, 752, 880][i];
    return '<linearGradient id="' + g + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + top + '" x2="0" y2="' + (top + [130, 140, 160, 230, 130][i]) + '"><stop stop-color="' + p.hills[i] + '"/><stop offset="1" stop-color="' + (i < 3 ? p.mist : p.hills[4]) + '" stop-opacity="1"/></linearGradient>' +
      '<path fill="' + p.hills[i] + '" d="' + line(ground[i]) + '"/><path fill="url(#' + g + ')" opacity="' + [.42, .36, .26, .9, 1][i] + '" d="' + line(ground[i]) + '"/>';
  }
  function win(x) {
    return '<rect x="' + (x - 7.5) + '" y="721" width="15" height="18" rx="1" fill="#ffd98a"/><path d="M' + x + ' 721v18M' + (x - 7.5) + ' 730h15" stroke="#4a3018" stroke-width="1.5" opacity=".75"/>';
  }
  function house(p) {
    var boards = ''; for (var y = 712; y < 760; y += 6) boards += 'M766 ' + y + 'H834';
    return '<path fill="' + p.roof + '" d="M814 652h11v44h-11zM812 650h15v5h-15z"/>' +
      '<path fill="' + p.wall + '" d="M766 702L800 664L834 702V766H766Z"/><path d="' + boards + '" stroke="#000" stroke-opacity=".22" stroke-width="1"/>' +
      '<path fill="' + p.roof + '" d="M800 654L845 705L840 710L800 665L760 710L755 705ZM793 762V738a7 7 0 0 1 14 0V762ZM772.5 721h15v18h-15zM812.5 721h15v18h-15zM793.6 692a6.4 6.4 0 1 0 12.8 0a6.4 6.4 0 1 0-12.8 0"/>';
  }
  var WAY = 'M793 760C791 772 800 780 814 792C834 809 838 822 812 842C776 870 742 888 758 928C770 958 800 980 806 1040H916C912 984 868 962 838 930C812 902 842 880 866 852C890 824 868 800 836 786C818 778 808 770 807 760Z';
  // What lights up: the lamp in the left window, the right one, the attic (in the listener's own colour), the open door.
  function light(n) {
    if (n === 1) return '<radialGradient id="axoglow"><stop stop-color="#ffc066" stop-opacity=".5"/><stop offset=".4" stop-color="#ff9d4a" stop-opacity=".17"/><stop offset="1" stop-color="#ff9d4a" stop-opacity="0"/></radialGradient><radialGradient id="axolawn1"><stop stop-color="#ffc774" stop-opacity=".32"/><stop offset="1" stop-color="#ffa24d" stop-opacity="0"/></radialGradient><circle cx="800" cy="738" r="148" fill="url(#axoglow)"/><ellipse cx="800" cy="768" rx="88" ry="17" fill="url(#axolawn1)"/>' + win(780);
    if (n === 2) return win(820);
    if (n === 3) return '<radialGradient id="axoattic"><stop stop-color="' + accent + '" stop-opacity=".5"/><stop offset="1" stop-color="' + accent + '" stop-opacity="0"/></radialGradient><circle cx="800" cy="692" r="30" fill="url(#axoattic)"/><circle cx="800" cy="692" r="6.4" fill="' + accent + '"/>';
    return '<linearGradient id="axolit" gradientUnits="userSpaceOnUse" x1="0" y1="758" x2="0" y2="960"><stop stop-color="#ffdf9e" stop-opacity=".95"/><stop offset=".3" stop-color="#ffbe6b" stop-opacity=".42"/><stop offset="1" stop-color="#ffa24d" stop-opacity="0"/></linearGradient><radialGradient id="axolawn"><stop stop-color="#ffc774" stop-opacity=".5"/><stop offset="1" stop-color="#ffa24d" stop-opacity="0"/></radialGradient>' +
      '<ellipse cx="803" cy="776" rx="96" ry="30" fill="url(#axolawn)"/><path fill="url(#axolit)" d="' + WAY + '"/><path fill="#ffe7b0" d="M793 762V738a7 7 0 0 1 14 0V762Z"/>';
  }
  function path(p) {
    return '<linearGradient id="axoway" gradientUnits="userSpaceOnUse" x1="0" y1="760" x2="0" y2="1010"><stop stop-color="' + p.mist + '" stop-opacity=".20"/><stop offset="1" stop-color="' + p.mist + '" stop-opacity=".05"/></linearGradient><path fill="url(#axoway)" d="' + WAY + '"/>';
  }
  // Small things that move by themselves, placed by the scene's own measures (1600 x 1000).
  function bit(c, x, y, r, css) { return '<i class="' + c + '" style="left:' + f(x - r) / 16 + '%;top:' + f(y - r) / 10 + '%;width:' + r / 8 + '%;height:' + r / 5 + '%;' + css + '"></i>'; }
  function fireflies(p) {
    if (p !== HOURS.night && p !== HOURS.dusk) return '';
    var r = rng(77), h = '';
    for (var i = 0; i < 9; i++) h += bit('axo-fly', 620 + r() * 380, 795 + r() * 120, 6, 'animation-delay:' + f(-r() * 9) + 's;animation-duration:' + f(6 + r() * 5) + 's');
    return h;
  }
  function stars(p, part) {
    var r = rng(91 + part * 17), d = '';
    for (var i = 0; i < 74; i++) { var y = Math.pow(r(), 1.35) * 600, big = r(); d += '<circle cx="' + f(r() * 1600) + '" cy="' + f(y) + '" r="' + f(big > .95 ? 1.9 : .5 + big * .75) + '" fill="' + (r() > .8 ? '#ffe6c4' : '#dfeaff') + '" opacity="' + f(.35 + r() * .65) + '"/>'; }
    return '<g opacity="' + p.stars + '">' + d + '</g>';
  }
  function heaven(p) {
    var s = p.sky, h = '<linearGradient id="axosky" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="720"><stop stop-color="' + s[0] + '"/><stop offset=".42" stop-color="' + s[1] + '"/><stop offset=".78" stop-color="' + s[2] + '"/><stop offset="1" stop-color="' + s[3] + '"/></linearGradient><path fill="url(#axosky)" d="M-100-900H1700V1040H-100Z"/><path fill="' + s[0] + '" d="M-100-900H1700V42H-100Z"/>';
    if (p.sun) h += '<radialGradient id="axosun"><stop stop-color="' + p.sun[0] + '"/><stop offset=".09" stop-color="' + p.sun[0] + '"/><stop offset=".13" stop-color="' + p.sun[0] + '" stop-opacity=".5"/><stop offset=".45" stop-color="' + p.sun[0] + '" stop-opacity=".16"/><stop offset="1" stop-color="' + p.sun[0] + '" stop-opacity="0"/></radialGradient><circle cx="' + p.sun[1] + '" cy="' + p.sun[2] + '" r="380" fill="url(#axosun)" opacity="' + p.sun[3] + '"/>';
    return h;
  }
  function clouds(p, k) {
    var r = rng(300 + k * 7), h = '<radialGradient id="axoc' + k + '"><stop stop-color="' + p.cloud + '" stop-opacity="' + (p === HOURS.night ? .16 : .30) + '"/><stop offset="1" stop-color="' + p.cloud + '" stop-opacity="0"/></radialGradient>';
    for (var i = 0; i < 5; i++) h += '<ellipse cx="' + f(r() * 1600) + '" cy="' + f(300 + k * 130 + r() * 170) + '" rx="' + f(200 + r() * 300) + '" ry="' + f(9 + r() * 24) + '" fill="url(#axoc' + k + ')"/>';
    return h;
  }
  function northern() {
    var h = '', c = ['#1ed78a', '#2fe0a0', '#28b8a8'];
    for (var k = 0; k < 3; k++) {
      h += '<linearGradient id="axoa' + k + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="' + c[k] + '" stop-opacity="0"/><stop offset=".72" stop-color="' + c[k] + '" stop-opacity=".30"/><stop offset=".93" stop-color="' + c[k] + '" stop-opacity=".62"/><stop offset="1" stop-color="' + c[k] + '" stop-opacity="0"/></linearGradient>';
      // Wide rays that overlap: a curtain, not bars.
      for (var x = -80; x < 1680; x += 9) {
        var b = 262 + k * 82 + Math.sin(x * .0042 + k * 2.1) * 62 + Math.sin(x * .0113 + k) * 22, n = .5 + .28 * Math.sin(x * .037 + k * 3) + .22 * Math.sin(x * .083 + k * 5 + Math.sin(x * .011) * 3), tall = 170 + n * 170 + k * 20,
          fade = Math.max(0, Math.sin((x + 200 * k) * .0036 + k * 1.3)) * (.10 + n * .30);
        if (fade > .02) h += '<rect x="' + x + '" y="' + f(b - tall) + '" width="30" height="' + f(tall) + '" fill="url(#axoa' + k + ')" opacity="' + Math.round(fade * 100) / 100 + '"/>';
      }
    }
    return h;
  }
  function smoke(p) { var h = ''; for (var i = 0; i < 10; i++) h += bit('axo-puff', 820, 644, 11, 'animation-delay:' + f(-i * .9) + 's;background:radial-gradient(closest-side,' + p.mist + '8c,' + p.mist + '00)'); return h; }

  var VB = 'viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"';
  var layer = function (c, body) { return '<div class="axo-l ' + c + '"><svg ' + VB + '>' + body + '</svg></div>'; };
  var accent = /^#[0-9a-f]{6}$/i.test(get('spotdl_mobile_accent')) ? get('spotdl_mobile_accent') : '#1ed760';

  // The whole scene as one still picture, every light on (or none yet).
  function picture(w, h, which, dark) {
    var p = HOURS[which || name], t = trees(), i, s = heaven(p) + (p.stars ? stars(p, 0) + stars(p, 1) : '') + clouds(p, 0) + clouds(p, 1);
    for (i = 0; i < 5; i++) { s += (i === 3 ? house(p) : '') + hill(i, p) + (i === 3 ? path(p) + (dark ? '' : light(1) + light(2) + light(3) + light(4)) : '') + (i ? '<path fill="' + p.wood[i - 1] + '" d="' + t[i - 1] + '"/>' : ''); }
    return '<svg ' + VB.replace('aria-hidden="true"', 'width="' + w + '" height="' + h + '"') + '>' + s + '</svg>';
  }

  var CSS = '#axdio-loading-overlay{position:fixed;inset:0;z-index:999999;overflow:hidden;background:var(--axo);cursor:default;user-select:none;-webkit-user-select:none;contain:strict}' +
    '#axdio-loading-overlay *{box-sizing:border-box}' +
    '.axo-l{position:absolute;inset:-3% -3% 0;}.axo-l>svg:first-child{display:block;width:100%;height:100%}' +
    '.axo-world{position:absolute;left:50%;bottom:0;width:max(106vw,164.8vh);aspect-ratio:1.6;transform:translateX(-50%)}.axo-world>i{position:absolute;border-radius:50%}.axo-w{position:absolute;left:40%;top:58%;width:20%;height:46%;opacity:0;will-change:opacity;transition:opacity .9s cubic-bezier(.3,0,.2,1)}.axo-1 .s1,.axo-2 .s2,.axo-3 .s3,.axo-4 .s4{opacity:1}' +
    '.axo-all{position:absolute;inset:0;transform-origin:50% calc(100% - max(25.75vh,16.56vw))}' +
    '.axo-say{position:absolute;left:0;right:0;top:max(15%,calc(env(safe-area-inset-top) + 56px));padding:0 28px;text-align:center;color:#fff;font:300 clamp(30px,4.2vw,58px)/1.12 "Plus Jakarta Sans","Segoe UI Variable",system-ui,sans-serif;letter-spacing:-.04em;text-shadow:0 1px 36px rgba(4,6,18,.45)}' +
    '.axo-say small{display:block;margin-top:14px;font-weight:400;font-size:clamp(14px,1.1vw,17px);line-height:1.5;letter-spacing:-.005em;color:rgba(255,255,255,.84);opacity:0;transition:opacity .8s}.axo-say small.on{opacity:1}' +
    '.axo-puff,.axo-fly{opacity:0}.axo-fly{background:radial-gradient(closest-side,#f4ffb8,rgba(217,240,122,.75) 24%,rgba(155,227,106,0))}' +
    '@media (prefers-reduced-motion:no-preference){' +
    '.axo-say b{font-weight:inherit;display:block;animation:axo-in 1.3s .12s cubic-bezier(.16,.84,.28,1) both}' +
    '.axo-l.h1{animation:axo-up 2.4s cubic-bezier(.12,.8,.2,1) both;--y:20px}.axo-l.h2{animation:axo-up 2.4s cubic-bezier(.12,.8,.2,1) both;--y:34px}.axo-l.h3{animation:axo-up 2.4s cubic-bezier(.12,.8,.2,1) both;--y:52px}.axo-l.h4{animation:axo-up 2.4s cubic-bezier(.12,.8,.2,1) both;--y:110px}' +
    '.axo-l.t0{animation:axo-twinkle 4.6s ease-in-out infinite alternate}' +
    '.axo-l.au{animation:axo-sway 11s ease-in-out infinite alternate}.axo-l.c0{animation:axo-drift 46s linear infinite alternate}' +
    '.axo-puff{animation:axo-smoke 9s linear infinite}.axo-fly{animation:axo-fly 8s ease-in-out infinite}' +
    '.axo-1 .s1{animation:axo-lamp .9s both}' +
    '#axdio-loading-overlay.out .axo-all{transform:scale(2.6);transition:transform .95s cubic-bezier(.6,0,.75,.3)}#axdio-loading-overlay.out .axo-say{opacity:0;transition:opacity .3s}' +
    '#axdio-loading-overlay.out{opacity:0;transition:opacity .62s .3s ease-in}}' +
    '@media (prefers-reduced-motion:reduce){#axdio-loading-overlay.out{opacity:0;transition:opacity .4s}}' +
    '#axdio-loading-overlay.out{pointer-events:none}' +
    '@keyframes axo-in{from{opacity:0;transform:translateY(16px)}}@keyframes axo-up{from{transform:translateY(var(--y))}}@keyframes axo-twinkle{from{opacity:.45}}' +
    '@keyframes axo-sway{from{transform:translateX(-1.6%) scaleY(.96);opacity:.72}to{transform:translateX(1.8%) scaleY(1.05)}}@keyframes axo-drift{from{transform:translateX(-2.6%)}to{transform:translateX(2.6%)}}' +
    '@keyframes axo-lamp{0%{opacity:0}18%{opacity:.7}30%{opacity:.35}100%{opacity:1}}' +
    '@keyframes axo-smoke{0%{opacity:0;transform:none}12%{opacity:.62}55%{transform:translate(45%,-350%) scale(2.6)}100%{opacity:0;transform:translate(190%,-720%) scale(4.6)}}@keyframes axo-fly{0%,100%{opacity:0;transform:none}30%{opacity:.9}55%{opacity:.25;transform:translate(16px,-14px)}75%{opacity:.8}}';

  var p = HOURS[window.AXSky || name], el = null, level = 0, t0 = Date.now(), slow = 0, late = 0;
  function build() {
    // Few layers, so a phone has little to keep: what hardly moves is one picture with the sky.
    var t = trees(), h = layer('sky', heaven(p) + (p.stars ? stars(p, 1) : '') + clouds(p, 1) + hill(0, p)), i, w = '';
    if (p.stars) h += layer('t0', stars(p, 0));
    if (p.aurora) h += layer('au', northern());
    h += layer('c0', clouds(p, 0));
    for (i = 1; i < 5; i++) w += '<svg class="axo-w s' + i + '" viewBox="640 580 320 460" xmlns="http://www.w3.org/2000/svg">' + light(i) + '</svg>';
    for (i = 1; i < 5; i++) h += layer('h' + i, (i === 3 ? house(p) : '') + hill(i, p) + (i === 3 ? path(p) : '') + '<path fill="' + p.wood[i - 1] + '" d="' + t[i - 1] + '"/>')
      .replace(/<\/div>$/, i === 3 ? '<div class="axo-world">' + smoke(p) + w + fireflies(p) + '</div></div>' : '</div>');
    var d = document.createElement('div');
    d.id = 'axdio-loading-overlay'; d.setAttribute('role', 'status'); d.style.setProperty('--axo', p.sky[0]);
    d.innerHTML = '<style>' + CSS + '</style><div class="axo-all">' + h + '</div><div class="axo-say"><b></b><small></small></div>';
    d.querySelector('b').textContent = greeting; d.setAttribute('aria-label', 'Axdio is opening');
    return d;
  }
  function step(n) { if (el && n > level) { for (; level < n;) el.classList.add('axo-' + ++level); } }
  function say(text) { if (!el) return; var s = el.querySelector('small'); s.textContent = text || ''; s.classList.toggle('on', !!text); }
  // The door opens, then we go in.
  function done(then) {
    clearTimeout(slow); clearTimeout(late);
    if (!el) { if (then) then(); return; }
    var o = el; el.classList.contains('out') || step(4); el = null;
    var gone = false, end = function () { if (gone) return; gone = true; o.remove(); if (then) then(); };
    setTimeout(function () { o.classList.add('out'); setTimeout(end, calm ? 420 : 960); }, calm ? 0 : 200);
  }
  window.AXOpening = { step: step, say: say, done: done, picture: picture, t0: t0, get element() { return el; }, parts: { hours: HOURS, ground: ground.map(line), wood: trees, way: WAY, house: house, stars: stars, clouds: clouds, northern: northern } };

  var here = document.currentScript;
  if (here && here.hasAttribute('data-show')) {
    el = build();
    here.parentNode.insertBefore(el, here);
    var wait = here.hasAttribute('data-wait');                // the Windows app, until the server answers
    if (!wait) late = setTimeout(done, 12000);                // whatever happens, never in the way for long
    slow = setTimeout(function () { if (el && !el.querySelector('small').textContent) say(navigator.onLine === false ? 'You\u2019re offline. Opening the music saved here.' : wait ? 'Waiting for your server.' : 'Gathering your music.'); }, 3500);
  }
})();
