/* A small photo studio for the dev pages: the planet's light (sun with soft shadow, sky, ground), its tone curve, and views.
   const s = await studio({ hour: 'noon' | 'gold' | 'dusk' | 'night', ground: true, size: 40 }); s.scene.add(thing); s.look(x, y, z, tx, ty, tz, fov); s.go();
   In the page: window.ready, window.settle() draws anew, window.look(...), window.hour(name). */
import * as T from '/web/app/planet/lib/three.js';
import { installTone } from '/web/app/planet/core/tone.js';
const HOURS = {        // sun direction, colour, strength; sky above, at the horizon, ground bounce
  noon: { sun: [.45, .8, .4], c: '#fff1de', i: 5.2, up: '#4f8fe0', low: '#cfe3f2', floor: '#6f7d4c', e: 1 }, gold: { sun: [.85, .24, .45], c: '#ffb46b', i: 4.4, up: '#5d83c4', low: '#ffd9ae', floor: '#6e6440', e: .8 },
  dusk: { sun: [-.8, .08, .3], c: '#ff8850', i: 1.4, up: '#2c3d74', low: '#e59a86', floor: '#3b3540', e: .45 }, night: { sun: [.3, .75, -.5], c: '#a9c2ff', i: .55, up: '#0a1330', low: '#1b2a52', floor: '#0c1120', e: .12 },
};
export async function studio({ hour = 'noon', ground = true, size = 40, shadow = 6, fov = 35, clear = false } = {}) {
  installTone(); const canvas = document.createElement('canvas'); document.body.style.margin = 0; document.body.append(canvas); Object.assign(canvas.style, { display: 'block', width: '100vw', height: '100vh' });
  const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: clear, preserveDrawingBuffer: true }); R.setPixelRatio(devicePixelRatio); R.setSize(innerWidth, innerHeight, false); R.toneMapping = T.CustomToneMapping; R.toneMappingExposure = .62; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(fov, innerWidth / innerHeight, .05, 400), sun = new T.DirectionalLight('#fff', 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0002; sun.shadow.normalBias = .015; sun.shadow.radius = 3; const c = sun.shadow.camera; c.left = c.bottom = -shadow; c.right = c.top = shadow; c.near = 1; c.far = 80; scene.add(sun, sun.target);
  const U = { up: { value: new T.Color() }, low: { value: new T.Color() }, floor: { value: new T.Color() }, sun: { value: new T.Vector3() }, glow: { value: new T.Color() }, e: { value: 1 } };
  const dome = new T.Mesh(new T.SphereGeometry(200, 48, 32), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: U, vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 v; uniform vec3 up, low, floor, sun, glow; uniform float e; void main(){ vec3 d = normalize(v); float h = d.y; vec3 c = mix(low, up, pow(clamp(h, 0., 1.), .45)); c = mix(c, floor * .8, smoothstep(.0, -.06, h)); float s = max(dot(d, sun), 0.); c += glow * (pow(s, 6.) * .12 + pow(s, 60.) * .4) * step(0., h); gl_FragColor = vec4(c * e, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` })); scene.add(dome);
  const floor = new T.Mesh(new T.CircleGeometry(size, 64).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#77805c', roughness: .95 })); floor.receiveShadow = true; if (ground) scene.add(floor);
  const pm = new T.PMREMGenerator(R); let env = null; dome.material.toneMapped = false;
  const s = {
    T, R, scene, camera, sun, floor, dome,
    hour(n) { const h = HOURS[n] || HOURS.noon; U.up.value.set(h.up); U.low.value.set(h.low); U.floor.value.set(h.floor); U.glow.value.set(h.c); U.e.value = h.e * 1.25; U.sun.value.set(...h.sun).normalize(); sun.color.set(h.c); sun.intensity = h.i; sun.position.copy(U.sun.value).multiplyScalar(40); const only = new T.Scene(); only.add(dome); env?.dispose(); env = pm.fromScene(only, 0, .1, 300); scene.environment = env.texture; scene.add(dome); dome.material.toneMapped = true; dome.material.needsUpdate = true; },
    look(x, y, z, tx = 0, ty = 1, tz = 0, f) { camera.position.set(x, y, z); if (f) camera.fov = f; camera.lookAt(tx, ty, tz); camera.updateProjectionMatrix(); },
    draw() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); R.render(scene, camera); },
    go() { s.draw(); window.ready = true; }, info: () => ({ calls: R.info.render.calls, triangles: R.info.render.triangles, geometries: R.info.memory.geometries, textures: R.info.memory.textures }),
  };
  s.hour(hour); Object.assign(window, { studio: s, look: (...a) => s.look(...a), hour: n => s.hour(n), settle: async () => { await s.before?.(); s.draw(); await new Promise(r => requestAnimationFrame(r)); } }); return s;
}
