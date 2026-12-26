/* Two helpers that work out things sample by sample, three faces of the ball each. Main side: crew(job, N, arrays, extra)
   waits until both are done; the arrays are shared memory. */
import './load.mjs';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
let team = null; const HALF = [[0, 3, 4], [1, 2, 5]];
export async function crew(job, N, arrays, extra) {
  team ??= HALF.map(() => new Worker(new URL('./crew.mjs', import.meta.url), { execArgv: ['--import', new URL('./load.mjs', import.meta.url).href] }));
  await Promise.all(team.map((w, i) => new Promise((ok, no) => { w.once('message', ok); w.once('error', no); w.postMessage({ job, N, arrays, extra, faces: HALF[i] }); })));
}
export const dismiss = () => { team?.forEach(w => w.terminate()); team = null; };
if (!isMainThread) { const { Grid } = await import('./grid.mjs'), jobs = await import('./jobs.mjs'); const grids = {}; parentPort.on('message', ({ job, N, arrays, extra, faces }) => { const g = grids[N] ??= new Grid(N); for (const f of faces) jobs[job](g, arrays, extra, f); parentPort.postMessage('done'); }); }
