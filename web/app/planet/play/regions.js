/* Axdio — The planet: its eight lands, in the order of the ground's biomes (core/terrain.js BIOMES). air: haze, mist and how
   high the mist reaches (m); tones: the land's own colours, accent: the one that calls. */
export const REGIONS = [
  { key: 'meadow', name: 'Morning Meadows', text: 'Where the music starts', tones: ['#8fbf5a', '#f6ecd2', '#8cc4e8'], accent: '#ff7a5c', great: 'horn', greatName: 'The Horn', air: [.00042, .00055, 42] },
  { key: 'forest', name: 'Whisperwood', text: 'The trees hum along', tones: ['#2f5a3c', '#7a5a3a', '#9fc0c4'], accent: '#ffb347', great: 'elder', greatName: 'The Elder Tree', air: [.0006, .0021, 30] },
  { key: 'peaks', name: 'Highstring Peaks', text: 'Songs carry far up here', tones: ['#7f8ea3', '#f4f6f8', '#d8b04a'], accent: '#e2483d', great: 'harpa', greatName: 'The Great Harp', air: [.0003, .0003, 60] },
  { key: 'snow', name: 'Stillwhite', text: 'Quiet, until you listen', tones: ['#f2f7fb', '#a8d0ea', '#9a94c8'], accent: '#ff9a4a', great: 'chimes', greatName: 'The Ice Chimes', air: [.0007, .0011, 40] },
  { key: 'moon', name: 'Nocturne', text: 'The sun has never been here', tones: ['#2c2f63', '#3f8f95', '#c8d2e6'], accent: '#ffeaa0', great: 'crescent', greatName: 'The Crescent', air: [.0005, .0012, 30] },
  { key: 'gold', name: 'Goldhour', text: "It's always evening", tones: ['#e2b657', '#c9793a', '#8a8f4a'], accent: '#e8432e', great: 'carillon', greatName: 'The Carillon', air: [.00055, .0008, 45] },
  { key: 'desert', name: 'Drumlands', text: 'The ground keeps time', tones: ['#c86f45', '#ecc88c', '#46b3ae'], accent: '#d63f8c', great: 'drum', greatName: 'The Thunder Drum', air: [.0008, .0005, 60] },
  { key: 'sea', name: 'Blue Refrain', text: 'Every wave, one more verse', tones: ['#28a9b8', '#fbf3df', '#4f9a55'], accent: '#ffd23f', great: 'light', greatName: 'The Organ Light', air: [.0005, .0006, 35] },
];
export const REGION = Object.fromEntries(REGIONS.map((r, i) => [r.key, Object.assign(r, { i })]));
