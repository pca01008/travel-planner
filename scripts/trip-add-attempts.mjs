import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export function createRequestAttempts(tripId, localDirectory = process.env.LOCALAPPDATA) {
  if (!localDirectory) throw new Error('Windows 로컬 요청 기록 폴더를 찾을 수 없습니다.');
  const directory = join(localDirectory, 'WestboundTrip', tripId, 'requests');
  function pathFor(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('요청 UUID를 확인해 주세요.');
    return join(directory, id + '.json');
  }
  async function read(file) {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('요청 기록을 확인할 수 없습니다. 버전 관리에서 확인해 주세요.');
    }
  }
  return {
    read: id => read(pathFor(id)),
    receipt: id => read(pathFor(id) + '.receipt'),
    // A separate receipt keeps the original exclusive claim intact even on a crash.
    record: (id, receipt) => writeFile(pathFor(id) + '.receipt', JSON.stringify(receipt), {flag: 'wx', flush: true}),
    async claim(id, revision, details = {}) {
      try {
        await mkdir(directory, { recursive: true });
        const handle = await open(pathFor(id), 'wx');
        try {
          await handle.writeFile(JSON.stringify({ ...details, revision, startedAt: new Date().toISOString() }) + '\n');
          await handle.sync();
        } finally {
          await handle.close();
        }
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw new Error('Windows 로컬 요청 기록을 저장할 수 없습니다. 폴더 접근 권한을 확인해 주세요.');
      }
    },
    async release(id) {
      try { await unlink(pathFor(id)); }
      catch (error) {
        if (error.code !== 'ENOENT') throw new Error('Windows 로컬 요청 기록을 정리할 수 없습니다. 같은 요청 ID로 상태를 확인해 주세요.');
      }
    }
  };
}
