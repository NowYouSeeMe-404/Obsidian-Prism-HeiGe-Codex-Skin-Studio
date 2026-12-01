import { rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

// Windows scanners can briefly hold the destination without FILE_SHARE_DELETE.
// Never unlink the committed file: readers must see either complete version.
export async function replaceStateFile(source, destination, { platform = process.platform, renameFile = rename, wait = delay } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { await renameFile(source, destination); return; }
    catch (error) {
      if (platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 4) throw error;
      await wait(10 * 2 ** attempt);
    }
  }
}
