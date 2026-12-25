/* Axdio — The planet: the screen over the picture. (First version: what can be done here, messages, the stick, talking.) */
const el = (t, c, h = '') => { const e = document.createElement(t); e.className = c; e.innerHTML = h; return e; };
export class Hud {
  constructor(w, root) {
    this.w = w; this.root = root; this.modal = false; this.panel = null; this.askEl = el('button', 'pn-ask'); this.askEl.type = 'button'; this.askEl.hidden = true; this.askEl.onclick = () => w.use(); this.toastEl = el('div', 'pn-toast'); this.stickEl = el('div', 'pn-stick', '<i></i>'); this.stickEl.hidden = true; this.veilEl = el('div', 'pn-veil'); this.nameEl = el('div', 'pn-name'); this.talkEl = el('div', 'pn-talk', '<b></b><p></p><div></div>'); this.talkEl.hidden = true; this.questEl = el('div', 'pn-quest'); this.markEl = el('div', 'pn-mark'); this.markEl.hidden = true;
    root.append(this.nameEl, this.askEl, this.toastEl, this.stickEl, this.veilEl, this.questEl, this.markEl, this.talkEl); w.on('region', ({ region }) => this.banner({ title: region.name, text: region.text })); this.talkEl.onclick = e => { if (!e.target.closest('button')) this.talkNext(); };
  }
  frame() { const q = this.q; if (!q) return; const t = `${q.title}: ${q.say}${q.of ? ` (${q.n || 0}/${q.of})` : ''}`; if (this.questEl.textContent !== t) this.questEl.textContent = t; const p = q.at(); this.markEl.hidden = !p || !!this.talking || this.w.busy; if (p) { const s = this.w.screen(p); this.markEl.style.transform = `translate(${Math.max(20, Math.min(innerWidth - 20, s.ahead ? s.x : innerWidth - 20)).toFixed(0)}px,${Math.max(30, Math.min(innerHeight - 60, s.y)).toFixed(0)}px)`; this.markEl.textContent = Math.round(q.far()) + ' m'; } }
  ask(o) { const t = o?.say || ''; if (t === this.askEl.textContent) return; this.askEl.textContent = t; this.askEl.hidden = !t; }
  toast(t) { this.toastEl.textContent = t; this.toastEl.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toastEl.classList.remove('on'), 2600); }
  banner({ title, text }) { this.nameEl.innerHTML = `<b></b><small></small>`; this.nameEl.firstChild.textContent = title; this.nameEl.lastChild.textContent = text || ''; this.nameEl.classList.add('on'); clearTimeout(this.nt); this.nt = setTimeout(() => this.nameEl.classList.remove('on'), 4200); }
  quest(o) { this.q = o; this.questEl.textContent = ''; this.markEl.hidden = true; }
  talk(o) { this.talking?.done?.(false); this.talking = null; this.talkEl.hidden = !o; if (!o) return Promise.resolve(false); return new Promise(done => { const [a, b, c] = this.talkEl.children; a.textContent = o.name; b.textContent = o.text; c.replaceChildren(...(o.choices || []).map((t, i) => { const x = el('button', ''); x.type = 'button'; x.textContent = t; x.onclick = () => end(i); return x; })); const end = v => { this.talking = null; o.done?.(); done(v); }; this.talking = { done: end, choices: !!o.choices }; }); }
  talkNext(close) { const t = this.talking; if (!t) return; if (close) t.done(false); else if (!t.choices) t.done(0); }
  gift({ title, text }) { return this.talk({ name: title, text }).then(() => { this.talkEl.hidden = true; }); }
  film() {}
  said() {}
  stick(o) { this.stickEl.hidden = !o; if (o) { this.stickEl.style.transform = `translate(${o.x}px,${o.y}px)`; this.stickEl.firstChild.style.transform = `translate(${o.dx}px,${o.dy}px)`; } }
  veil(on) { this.veilEl.classList.toggle('on', on); return new Promise(r => setTimeout(r, on ? 260 : 60)); }
  back() { return false; }
  dispose() {}
}
