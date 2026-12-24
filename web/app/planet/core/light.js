/* Axdio — The planet: the sun's (or the moon's) shadows. Several maps round the player, each wider and coarser than the last;
   the wide ones are drawn anew only every few frames. Layer 0 is seen and casts shadows, layer 1 only casts, layer 2 is seen
   but casts only into the two finest maps (small things). */
import * as T from '/web/app/planet/lib/three.js';
import { R } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
export class Light {
  constructor(scene, q) {
    this.n = 0; this.first = true; this.all = q.maps.map(([size, r], i) => {
      const l = new T.DirectionalLight('#fff', 1), s = l.shadow, c = s.camera; l.castShadow = true; s.mapSize.set(size, size); s.autoUpdate = false; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = r * 2 + 700; c.layers.mask = i < 2 ? 7 : 3; c.updateProjectionMatrix(); scene.add(l, l.target); const px = r * 2 / size; U.axSB.value[i].set(px * 1.7, px * 1.1 / (c.far - c.near), 1 / size, 0); return { l, s, r, px };
    });
  }
  frame(cam, c, lamp, quick = 1) {
    const col = U.axSunC.value; this.all[0].l.color.copy(col); this.n++; _up.set(0, 1, 0); if (Math.abs(lamp.y) > .92) _up.set(1, 0, 0); _x.crossVectors(_up, lamp).normalize(); _y.crossVectors(lamp, _x); cam.getWorldDirection(_f); _f.addScaledVector(c, -_f.dot(c)); const flat = _f.length(); if (flat > 1e-4) _f.multiplyScalar(1 / flat);
    this.all.forEach(({ l, s, r, px }, i) => {
      if (!this.first && this.n % Math.max(1, Math.round(2 ** i / quick)) !== 0) return;
      _p.copy(cam.position); const h = _p.length() - R; if (h > r * .5) _p.multiplyScalar((R + r * .3) / _p.length()); _p.addScaledVector(_f, r * .62 * Math.min(1, flat * 1.4)); const a = Math.round(_p.dot(_x) / px) * px, b = Math.round(_p.dot(_y) / px) * px, d = _p.dot(lamp); _p.set(0, 0, 0).addScaledVector(_x, a).addScaledVector(_y, b).addScaledVector(lamp, d);
      l.target.position.copy(_p); l.position.copy(_p).addScaledVector(lamp, r + 600); s.camera.up.copy(_up); l.updateMatrixWorld(); l.target.updateMatrixWorld(); s.updateMatrices(l); s.needsUpdate = true; U.axSM.value[i].copy(s.matrix).multiply(_m.makeTranslation(c.x * R, c.y * R, c.z * R));
    }); this.first = false;
  }
  dispose() { for (const { l, s } of this.all) { s.dispose(); l.dispose(); l.parent?.remove(l, l.target); } }
}
const _x = new T.Vector3(), _y = new T.Vector3(), _p = new T.Vector3(), _f = new T.Vector3(), _up = new T.Vector3(), _m = new T.Matrix4();
