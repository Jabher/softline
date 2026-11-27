import { open, readFile, unlink, mkdir, rmdir } from 'node:fs/promises';
import { hostname } from 'node:os';
import { z } from 'zod';

/** Recover only a proven dead local owner; a separate recovery mutex prevents reclaim races. */
export async function acquireScanLock(path: string, startedAt: string) {
  const create = () => open(path, 'wx');
  let handle;
  try { handle = await create(); }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    const recovery = `${path}.recovery`;
    await mkdir(recovery).catch(() => { throw new Error(`Scanner locked or recovery in progress: ${path}`); });
    try {
      const owner = z.object({ pid: z.number().int().positive(), hostname: z.string() }).safeParse(JSON.parse(await readFile(path, 'utf8')));
      if (!owner.success || owner.data.hostname !== hostname()) throw new Error(`Scanner locked: ${path}; owner cannot be verified locally`);
      let dead = false;
      try { process.kill(owner.data.pid, 0); } catch (e) { dead = e instanceof Error && 'code' in e && e.code === 'ESRCH'; }
      if (!dead) throw new Error(`Scanner locked by live/unverifiable process: ${path}`);
      await unlink(path);
      handle = await create();
    } finally { await rmdir(recovery); }
  }
  await handle.writeFile(JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt }));
  return { async release() { await handle.close(); await unlink(path); } };
}
