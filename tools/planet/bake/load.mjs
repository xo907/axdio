// The page's modules are imported by absolute path (/web/...): this lets node find them too.
import { register } from 'node:module';
const root = new URL('../../..', import.meta.url).href.replace(/\/$/, '');
register('data:text/javascript,' + encodeURIComponent(`export const resolve = (s, c, next) => next(s.startsWith('/web/') ? ${JSON.stringify(root)} + s : s, c);`));
