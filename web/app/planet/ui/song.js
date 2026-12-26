/* Axdio — The planet: the song that's playing: its cover with the record in it, a thin line of progress, like, pause, next. It
   shows itself in full when a song begins, then only the cover stays. */
import { el, text, esc } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
export class Song {
  constructor(hud) {
    this.hud = hud; this.w = hud.w; this.ax = hud.w.ax || {}; this.wait = 0; this.full = 6; this.key = null; const b = (k, i, n) => `<button type="button" data-do="${k}" aria-label="${n}" title="${n}">${icon(i)}</button>`;
    this.box = el('div.ph-song.ph-plate.shut', { hidden: true, set: { role: 'group', 'aria-label': 'The song' }, html: `<button type="button" class="cover" data-do="open" aria-label="Songs of the party"><span class="rec"></span><span class="art"></span></button><div class="tx"><b></b><small></small><div class="bar"><i></i></div></div><div class="btns">${b('like', 'heart', 'Like this song')}${b('toggle', 'pause', 'Pause')}${b('next', 'next', 'Next song')}</div>`, on: { click: e => this.click(e), pointerenter: e => { if (e.pointerType === 'mouse') { this.over = true; this.shape(); } }, pointerleave: () => { this.over = false; this.full = Math.max(this.full, 1.2); this.shape(); } } });
    const q = s => this.box.querySelector(s); this.art = q('.art'); this.rec = q('.rec'); this.title = q('b'); this.artist = q('small'); this.bar = q('.bar i'); this.like = q('[data-do="like"]'); this.toggle = q('[data-do="toggle"]'); this.nextB = q('[data-do="next"]');
  }
  get party() { return this.ax.Party; }
  track() { return this.party?.track?.() || null; }
  // Like the song (key L too): hearts fly for it.
  heart() { const t = this.track(), A = this.ax; if (!t || window.AXGuest || !A.toggleLike) return; const was = A.isLiked(t); A.toggleLike(t); if (!was && A.isLiked(t)) { const w = this.w; w.fx?.burst(w.me.head, 22, ['#ff7a5c', '#ff9fb6', '#fff5e1'], 2.6, 1, 'heart'); w.sound?.ui?.('like'); A.haptic?.(15); } this.full = Math.max(this.full, 3); this.look(); }
  skip() { const P = this.party, v = P?.v; if (!v) return; if (v.can_control) P.op('next'); else if (P.canVote?.()) P.vote(!v.skip.mine); }
  click(e) { const k = e.target.closest('[data-do]')?.dataset.do, P = this.party; if (!k) return; this.hud.ui('press'); if (k === 'open') { if (this.hud.kind === 'touch' && this.shut) { this.full = 6; this.shape(); } else if (!this.hud.does('songs')) this.full = 6; } else if (k === 'like') this.heart(); else if (k === 'next') this.skip(); else if (P?.blocked) P.listenAlong(); else P?.op(P.v.state.playing ? 'pause' : 'resume'); }
  shape() { const shut = !(this.over || this.full > 0 || this.box.contains(document.activeElement) && document.activeElement.matches(':focus-visible')); if (shut !== this.shut) { this.shut = shut; this.box.classList.toggle('shut', shut); } }
  // Four times a second: which song, how far, what one may do.
  look() {
    const P = this.party, v = P?.v, st = v?.state, t = this.track(), any = !!(v && v.id); if (this.box.hidden === any) this.box.hidden = !any; if (!any) return; const key = t ? t.rel : ''; if (key !== this.key) { this.key = key; this.full = 7; text(this.title, t ? t.title : 'No song yet'); text(this.artist, t ? t.artist : v.can_add ? 'Add one to start the music' : 'The host picks the songs'); this.art.style.backgroundImage = t && this.ax.coverUrl ? `url("${esc(this.ax.coverUrl(t.rel, 256))}")` : ''; this.art.innerHTML = t ? '' : icon('notes'); }
    const on = !!st.playing && !!t; if (on !== this.on) { this.on = on; this.box.classList.toggle('on', on); this.toggle.innerHTML = icon(on ? 'pause' : 'play'); const n = on ? 'Pause' : 'Play'; this.toggle.title = n; this.toggle.setAttribute('aria-label', n); } const m = this.w.music, dur = m?.dur || st.dur || 0, k = dur && t ? Math.min(1, (m?.pos || 0) / dur) : 0; this.bar.style.transform = `scaleX(${k.toFixed(4)})`;
    const liked = !!t && !!this.ax.isLiked?.(t); if (this.like.getAttribute('aria-pressed') !== String(liked)) { this.like.setAttribute('aria-pressed', liked); this.like.title = liked ? 'Take it off Liked Songs' : 'Like this song'; this.like.setAttribute('aria-label', this.like.title); } this.like.hidden = !t || !this.ax.U?.username || !!window.AXGuest; this.toggle.hidden = !v.can_control || !t; const vote = !v.can_control && !!P.canVote?.(); this.nextB.hidden = !t || !(v.can_control || vote); if (vote) { const n = `Vote to skip, ${v.skip.votes} of ${v.skip.need}`; if (this.nextB.title !== n) { this.nextB.title = n; this.nextB.setAttribute('aria-label', n); } }
  }
  frame(dt) { if (this.full > 0) this.full -= dt; if ((this.wait -= dt) > 0) return; this.wait = .25; this.look(); this.shape(); }
}
