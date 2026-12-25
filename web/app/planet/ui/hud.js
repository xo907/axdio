/* Axdio — The planet: the screen over the picture. (First version: what can be done here, messages, the stick.) */
const el = (t, c, h = '') => { const e = document.createElement(t); e.className = c; e.innerHTML = h; return e; };
export class Hud {
  constructor(w, root) { this.w = w; this.root = root; this.modal = false; this.panel = null; this.askEl = el('button', 'pn-ask'); this.askEl.type = 'button'; this.askEl.hidden = true; this.askEl.onclick = () => w.use(); this.toastEl = el('div', 'pn-toast'); this.stickEl = el('div', 'pn-stick', '<i></i>'); this.stickEl.hidden = true; this.veilEl = el('div', 'pn-veil'); this.nameEl = el('div', 'pn-name'); root.append(this.nameEl, this.askEl, this.toastEl, this.stickEl, this.veilEl); w.on('region', ({ region }) => this.banner({ title: region.name, text: region.text })); }
  frame() {}
  ask(o) { const t = o?.say || ''; if (t === this.askEl.textContent) return; this.askEl.textContent = t; this.askEl.hidden = !t; }
  toast(t) { this.toastEl.textContent = t; this.toastEl.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toastEl.classList.remove('on'), 2600); }
  banner({ title, text }) { this.nameEl.innerHTML = `<b></b><small></small>`; this.nameEl.firstChild.textContent = title; this.nameEl.lastChild.textContent = text || ''; this.nameEl.classList.add('on'); clearTimeout(this.nt); this.nt = setTimeout(() => this.nameEl.classList.remove('on'), 4200); }
  said() {}
  stick(o) { this.stickEl.hidden = !o; if (o) { this.stickEl.style.transform = `translate(${o.x}px,${o.y}px)`; this.stickEl.firstChild.style.transform = `translate(${o.dx}px,${o.dy}px)`; } }
  veil(on) { this.veilEl.classList.toggle('on', on); return new Promise(r => setTimeout(r, on ? 260 : 60)); }
  back() { return false; }
  dispose() {}
}
