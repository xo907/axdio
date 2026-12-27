/* Axdio — The planet: drawing a picture with nothing but a shader: one big triangle over a target. */
import * as T from '/web/app/planet/lib/three.js';
const tri = new T.BufferGeometry(); tri.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const scene = new T.Scene(), mesh = new T.Mesh(tri), cam = new T.Camera(); mesh.frustumCulled = false; scene.add(mesh); scene.matrixWorldAutoUpdate = false;
const every = new Set();       // all passes there are
export const paint = (fragmentShader, uniforms = {}, more = {}) => { const m = new T.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: T.NoBlending, vertexShader: 'varying vec2 uv0; void main() { uv0 = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 uv0;\n' + fragmentShader, ...more }); every.add(m); m.addEventListener('dispose', () => every.delete(m)); return m; };
// Makes the shaders of all passes ready, side by side.
export const warm = renderer => renderer.compileAsync({ traverse(f) { for (const m of every) f(Object.create(mesh, { material: { value: m } })); }, traverseVisible() {} }, cam);
export function run(renderer, material, target = null, face = 0) { mesh.material = material; const auto = renderer.autoClear, sh = renderer.shadowMap.autoUpdate; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(target, face); renderer.render(scene, cam); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sh; }
export const target = (w, h, o = {}) => { const t = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, stencilBuffer: false, ...o }); t.texture.generateMipmaps = !!o.generateMipmaps; return t; };
