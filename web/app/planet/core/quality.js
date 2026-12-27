/* Axdio — The planet: how much is drawn. 1 Light (weak phones) to 4 Ultra (graphics cards). Picked by itself from a guess and
   from how long frames take, or by the player. Everything that costs looks here. */
export const LEVELS = [null,
  { name: 'Light', px: 1, sharp: 2, msaa: 0, float: false, maps: [[1024, 26]], tex: 512, cells: 16, split: 1.6, grass: 0, reach: 18, flora: .55, bloom: false, ao: false, clouds: 384, steps: 20, sky: 1, water: 1, persons: [2, 5], small: 45 },
  { name: 'Balanced', px: 1.5, sharp: 4, msaa: 2, float: true, maps: [[1024, 14], [1024, 70]], tex: 512, cells: 32, split: 1.7, grass: .45, reach: 45, flora: .8, bloom: true, ao: false, clouds: 640, steps: 26, sky: 1, water: 2, persons: [3, 8], small: 70 },
  { name: 'High', px: 2, sharp: 8, msaa: 4, float: true, maps: [[2048, 13], [2048, 48], [2048, 190]], tex: 1024, cells: 32, split: 2.1, grass: 1, reach: 90, flora: 1, bloom: true, ao: true, clouds: 1024, steps: 34, sky: 2, water: 3, persons: [5, 14], small: 100 },
  { name: 'Ultra', px: 3, sharp: 16, msaa: 4, float: true, maps: [[3072, 12], [2048, 40], [2048, 130], [2048, 460]], tex: 1024, cells: 32, split: 3, grass: 2, reach: 150, flora: 1.6, bloom: true, ao: true, clouds: 1536, steps: 48, sky: 2, water: 4, persons: [10, 30], small: 170 },
];
/* px: pixels per CSS pixel at most; sharp: how sharp pictures stay when seen at a slant; msaa: smooth edges; maps: shadow maps [size, metres from the player]; tex: texture size;
   cells, split: how fine the ground is; grass: how many blades, reach: how far (m); flora: how far trees keep their details;
   clouds: size of the sky's cloud picture and steps through a cloud; persons: how many people near, middle; small: how far small things show (m). */
export const PICK = 'axdio_planet_quality';
export function guess() {
  const n = navigator, touch = matchMedia('(pointer: coarse)').matches, mem = n.deviceMemory || (touch ? 4 : 8), cores = n.hardwareConcurrency || 4; let gpu = '';
  try { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'); gpu = g ? String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : ''; g?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* then without */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 1;
  if (/RTX|Radeon RX [67-9]\d\d\d|RX 9\d\d\d|M[1-9] (Pro|Max|Ultra)|Arc\(TM\) [AB][57]/i.test(gpu)) return 4;
  if (/GTX|Radeon|Apple M\d|Apple GPU|Quadro|Arc/i.test(gpu) && !touch) return 3;
  if (touch) return mem >= 8 && cores >= 8 || /Adreno \(TM\) [78]\d\d|Apple GPU|Mali-G7[1-9]\d|Mali-G[67]1[05]|Immortalis|Xclipse/i.test(gpu) ? 2 : 1;
  return mem <= 4 || cores <= 4 ? 1 : 2;
}
