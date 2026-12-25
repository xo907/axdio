/* node --import ./web.mjs file.mjs : lets node load the planet's own modules by their address on the server (/web/...), with just enough of a page for them to load. */
import { register } from 'node:module'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return n(s.startsWith('/web/') ? 'file://' + ${JSON.stringify(root)} + s : s, c); } export async function load(u, c, n) { return n(u, u.includes('/web/app/planet/') && u.endsWith('.js') ? { ...c, format: 'module' } : c); }`));
globalThis.document ||= { createElement: () => ({ getContext: () => null, style: {} }), createElementNS: () => ({ style: {} }) };
