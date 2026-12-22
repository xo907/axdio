// Renders the app's icons from SVG: the app icon (electron-builder makes the .ico from it), the tray icon, and the
// buttons shown under the taskbar thumbnail (previous, play, pause, next).
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const root = path.join(__dirname, '..');
// The same shape and colours as web/icons/icon.svg, the logo's master (512 x 512), in a circle.
const LOGO = 'M105.9 384A4.2 4.2 0 0 1 102.2 377.8L230.2 142.8A28.5 28.5 0 0 1 280.2 142.8L309.2 195.9L285.2 239.9L255.25 185.3L151.4 376.2A15 15 0 0 1 138.2 384ZM230.8 384A4.2 4.2 0 0 1 227.1 377.8L359.7 135.8A15 15 0 0 1 372.9 128L405.2 128A4.2 4.2 0 0 1 408.9 134.2L342.2 256.4L408.5 377.8A4.2 4.2 0 0 1 404.8 384L372.2 384A15 15 0 0 1 359 376.2L317.75 300L276.1 376.2A15 15 0 0 1 262.9 384Z';
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><defs><radialGradient id="g" gradientUnits="userSpaceOnUse" cx="256" cy="256" r="362"><stop offset="0" stop-color="#1fe560"/><stop offset=".43" stop-color="#18d255"/><stop offset=".66" stop-color="#13c650"/><stop offset="1" stop-color="#0fc14d"/></radialGradient></defs><circle cx="256" cy="256" r="245.333" fill="url(#g)"/><path fill="#0b0b0c" d="${LOGO}"/></svg>`;
const glyph = d => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#FFFFFF" d="${d}"/></svg>`;
const GLYPHS = {
  play: 'M7.05 3.606l13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z',
  pause: 'M5.5 3.5h4.5v17H5.5zM14 3.5h4.5v17H14z',
  prev: 'M5 4.5h2.2v15H5zM20 5.6v12.8a.6.6 0 0 1-.93.5L9.6 12.5a.6.6 0 0 1 0-1L19.07 5.1a.6.6 0 0 1 .93.5z',
  next: 'M16.8 4.5H19v15h-2.2zM4 5.6v12.8a.6.6 0 0 0 .93.5l9.47-6.4a.6.6 0 0 0 0-1L4.93 5.1a.6.6 0 0 0-.93.5z',
};

function png(svg, size, out) {
  const data = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, data);
}

png(logo, 512, path.join(root, 'build', 'icon.png'));
png(logo, 256, path.join(root, 'assets', 'icon.png'));
png(logo, 32, path.join(root, 'assets', 'tray.png'));
png(logo, 64, path.join(root, 'assets', 'tray@2x.png'));
for (const [name, d] of Object.entries(GLYPHS)) {
  png(glyph(d), 16, path.join(root, 'assets', `${name}.png`));
  png(glyph(d), 32, path.join(root, 'assets', `${name}@2x.png`));
}
console.log('icons rendered');
