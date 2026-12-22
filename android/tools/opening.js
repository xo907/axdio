// Writes the opening picture's shapes for the Android app from the website's (web/app/opening.js), so both show the
// same valley:   node android/tools/opening.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
global.window = { AXHour: 22 }; global.localStorage = { getItem: () => '' }; global.document = { currentScript: null }; global.performance = global.performance || { now: () => 0 };
global.matchMedia = undefined;
new Function('window', 'localStorage', 'document', fs.readFileSync(path.join(root, 'web/app/opening.js'), 'utf8'))(global.window, global.localStorage, global.document);
const P = global.window.AXOpening.parts, num = (t, k) => +new RegExp(`\\b${k}="([^"]+)"`).exec(t)[1];
const tags = (svg, name) => svg.match(new RegExp(`<${name} [^>]*>`, 'g')) || [];
const all = { ...P.hours.night, stars: 1 };
const out = {
  hours: Object.fromEntries(Object.entries(P.hours).map(([k, h]) => [k, { ...h, sun: h.sun ? { color: h.sun[0], x: h.sun[1], y: h.sun[2], o: h.sun[3] } : undefined }])),
  ground: P.ground, wood: P.wood(), way: P.way,
  stars: [0, 1].map(i => tags(P.stars(all, i), 'circle').map(t => [num(t, 'cx'), num(t, 'cy'), num(t, 'r'), num(t, 'opacity')])),
  clouds: [0, 1].map(i => tags(P.clouds(all, i), 'ellipse').map(t => [num(t, 'cx'), num(t, 'cy'), num(t, 'rx'), num(t, 'ry')])),
  aurora: tags(P.northern(), 'rect').map(t => [+/axoa(\d)/.exec(t)[1], num(t, 'x'), num(t, 'y'), num(t, 'height'), num(t, 'opacity')]),
};
const file = path.join(root, 'android/app/src/main/assets/opening.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out) + '\n');
console.log(file, fs.statSync(file).size);
