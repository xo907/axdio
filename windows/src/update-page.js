// The update screen's story. The app (updates.js) says how the update is going; this tells it: what's on its way,
// what's new in it (the release's own notes, one at a time), then the way in. The picture follows the real download.
'use strict';
const $ = id => document.getElementById(id);
const A = window.axdioUpdate;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scene = createScene($('scene'), { still: calm });
const stage = $('stage'), words = $('words');

let st = { phase: 'checking' }, shown = '', acts = '', beats = [], at = -1, turn = 0, left = false, checkedAt = 0, opened = performance.now(), hold = 0;

// ---------- Words ----------
let coming = 0;
function say(title, text) {
  const key = title + '|' + text;
  if (key === shown) return;
  shown = key;
  for (const old of [...words.children]) {
    if (old.classList.contains('gone')) continue;
    old.classList.add('gone'); old.setAttribute('aria-hidden', 'true'); setTimeout(() => old.remove(), 1000);
  }
  if (!title) return;
  const beat = document.createElement('div'), h = document.createElement('h1'), list = title.split(' ');
  beat.className = 'beat';
  h.setAttribute('aria-label', title);
  list.forEach((w, i) => {
    const s = document.createElement('span');
    s.className = 'w'; s.textContent = w; s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--i', i);
    h.append(s, i < list.length - 1 ? ' ' : '');
  });
  beat.append(h);
  if (text) { const p = document.createElement('p'); p.textContent = text; p.style.setProperty('--p', `${.45 + list.length * .085}s`); beat.append(p); }
  clearTimeout(coming);                                   // words that were still to come are old already
  coming = setTimeout(() => words.append(beat), words.children.length ? 620 : 0);
}
function buttons(list) {
  const key = list.map(b => b[0]).join('|');
  if (key === acts) return;
  acts = key;
  $('acts').replaceChildren(...list.map(([label, act, main], i) => {
    const b = document.createElement('button');
    b.textContent = label; b.type = 'button'; if (main) b.className = 'main';
    b.style.animationDelay = `${i * .12 + .2}s`;
    b.addEventListener('click', e => { e.stopPropagation(); act(); });
    return b;
  }));
}
let home = 0;
function look(to) {
  home = Math.max(home, to);
  if (scene) scene.home = home; else $('dawn').style.opacity = Math.max(0, (home - .4) / .6).toFixed(3);
}
const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

// ---------- The story ----------
function makeBeats() {
  const notes = (st.notes || []).slice(0, 6);
  return [
    { title: 'There\u2019s something new.', text: st.phase === 'ready' ? `Axdio ${st.version} has already arrived. Here\u2019s what came with it.` : `Axdio ${st.version} is on its way. Keep listening, the music won\u2019t stop.`, time: 5200 },
    ...notes.map(n => ({ title: n.title, text: n.text, time: Math.min(11000, 4600 + (n.title.length + n.text.length) * 34) })),
  ];
}
function next() {
  clearTimeout(turn);
  if (left || !['downloading', 'ready'].includes(st.phase)) return;
  if (at < beats.length) at++;
  if (at < beats.length) {
    if (scene && at) scene.wish();
    say(beats[at].title, beats[at].text);
    turn = setTimeout(next, beats[at].time);
  }
  update();
}

function update() {
  if (left) return;
  const p = st.phase, get = p === 'downloading';
  $('ver').textContent = st.version && st.version !== st.current && !['arrived', 'none'].includes(p) ? `Axdio ${st.current} \u2192 ${st.version}` : `Axdio ${st.current || ''}`;
  $('line').classList.toggle('on', p === 'checking' || (get && st.percent != null));
  $('line').classList.toggle('looking', p === 'checking');            // it's busy: a light goes along the bottom
  if (p === 'checking') { $('line').firstElementChild.style.transform = ''; $('line').removeAttribute('aria-valuenow'); }
  if (get && st.percent != null) {
    $('line').firstElementChild.style.transform = `scaleX(${st.percent / 100})`; $('line').setAttribute('aria-valuenow', Math.round(st.percent));
  }
  $('count').textContent = get && st.total ? `${mb(st.done)} of ${mb(st.total)} MB` : '';
  document.body.classList.toggle('bright', p === 'installing');
  document.body.classList.toggle('hush', p === 'installing');

  if (scene && !['installing', 'arrived'].includes(p)) scene.light = 0;

  if (p === 'checking') { look(.05); say('Looking down the road.', slow ? 'Still checking for a new version. The connection seems slow, so this can take a little longer.' : `Checking for a version newer than ${st.current || 'this one'}.`); buttons([['Back to the music', close]]); }
  else if (p === 'none') {
    look(.84); say('You\u2019re already home.', `You\u2019re up to date: Axdio ${st.current} is the newest version.`);
    buttons([['Back to the music', close, true]]);
  } else if (get || p === 'ready') {
    if (at < 0) { beats = makeBeats(); next(); return; }
    const told = at >= beats.length;
    if (get) {
      look(.08 + .70 * (st.percent || 0) / 100);
      if (told) say('The lights are coming on.', 'The rest of the update is still on its way.');
      buttons([['Keep it in the background', close]]);
    } else {
      look(told ? 1 : .34 + .44 * Math.max(0, at) / Math.max(1, beats.length));
      if (told) say('The door is open.', `Axdio closes for a few seconds and comes back as ${st.version}${st.playing ? ', with your music' : ''}.`);
      buttons(told ? [['Later, when I quit', close], ['Step inside', install, true]] : [['Later', close], ['Update now', install]]);
    }
  } else if (p === 'installing') {
    clearTimeout(turn); look(1); say('Back in a moment.', ''); buttons([]);
    if (scene && !scene.light) scene.light = 1;
  } else if (p === 'arrived') {
    say('Welcome home.', `You\u2019re on Axdio ${st.current}. Everything is where you left it.`);
    buttons([[st.resume ? 'Pick up the music' : 'Come in', close, true]]);
    if (!turn) turn = setTimeout(close, 9000);
  } else if (p === 'portable') {
    look(.62); say('This one travels light.', `The portable Axdio doesn\u2019t update itself. ${st.version ? `Download ${st.version}, then use it in place of this file.` : 'You can download the newest one, then use it in place of this file.'}`);
    buttons([['Back to the music', close], [st.version ? `Download ${st.version}` : 'Open the download page', () => A.cmd('download'), true]]);
  } else if (p === 'failed') {
    look(.5); say('Not quite this time.', `The update to ${st.version} didn\u2019t finish, so you\u2019re still on ${st.current}. Nothing is lost.`);
    buttons([['Not now', close], ['Try again', () => A.cmd('retry'), true]]);
  } else if (p === 'error') {
    look(.3); say('The road is closed for now.', st.error || 'Couldn\u2019t reach the update. Check your connection and try again. Nothing has changed.');
    buttons([['Back to the music', close], ['Try again', () => A.cmd('retry'), true]]);
  }
}
function install() { A.cmd('install'); }
function close() {
  if (left || st.phase === 'installing') return;
  left = true; clearTimeout(turn);
  stage.classList.add('out');
  if (st.phase === 'arrived') A.cmd('resume');
  setTimeout(() => A.cmd('closed'), calm ? 500 : 1250);
}

let slow = false, slowT = 0;
function take(s) {
  // A quick answer still gets a moment to be read.
  const now = performance.now();
  if (st.phase === 'checking' && s.phase !== 'checking' && checkedAt && now - checkedAt < 2600) { clearTimeout(hold); hold = setTimeout(() => take(s), 2600 - (now - checkedAt)); return; }
  clearTimeout(hold);
  if (s.phase === 'checking' && (st.phase !== 'checking' || !checkedAt)) {
    checkedAt = now; slow = false; clearTimeout(slowT);
    slowT = setTimeout(() => { if (st.phase === 'checking') { slow = true; update(); } }, 7000);
  }
  if (st.phase !== s.phase && !['downloading', 'ready'].includes(s.phase)) { clearTimeout(turn); turn = 0; at = -1; }
  st = s;
  update();
}

// ---------- Moving through it ----------
addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); close(); }
  else if (e.key === 'Enter' && document.activeElement === document.body) { const b = document.querySelector('button.main'); if (b) b.click(); }
  else if (e.key === 'ArrowRight' || (e.key === ' ' && document.activeElement === document.body)) { e.preventDefault(); if (at >= 0 && at < beats.length) next(); }
});
stage.addEventListener('click', () => { if (at >= 0 && at < beats.length && performance.now() - opened > 1200) next(); });
let idle = 0;
const awake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 3500); };
addEventListener('pointermove', awake); awake();

(async () => {
  // The answer can come before the first words are up: what's shown then is the latest, not how it was at the start
  // (that said "checking" over the answer, for good).
  let latest = null, begun = false;
  A.on(v => { latest = v; if (begun) take(v); });
  const s = latest = await A.get();
  if (scene) {
    if (s.phase === 'arrived') { stage.classList.add('lit'); scene.jump(1, 1); }
    scene.start();
    if (s.phase === 'arrived') setTimeout(() => { scene.light = 0; }, 250);
  }
  else { stage.classList.add('plain'); if (s.phase === 'arrived') look(1); }
  requestAnimationFrame(() => stage.classList.add('in'));
  setTimeout(() => { begun = true; take(latest); }, s.phase === 'arrived' ? 1500 : 900);
})();
