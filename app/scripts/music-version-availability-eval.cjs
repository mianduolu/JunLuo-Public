const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const song = (id = 1, name = '测试曲', artist = '演奏者') => ({ id, name, artists: [{ name: artist }], album: { name: '' }, duration: 200000, fee: 1 });
let groups = 0;
function fixture(config = {}) {
  let streams = 0, lyrics = 0; const queries = [];
  const fetch = async (url, init) => {
    if (config.fetch) return config.fetch(url, init);
    let payload;
    if (url.includes('/search/')) {
      const keyword = new URLSearchParams(init.body).get('s'); queries.push(keyword);
      payload = { result: { songs: config.search ? config.search(keyword) : [song()] } };
    } else if (url.includes('/lyric')) {
      lyrics++; payload = { code: 200, lrc: { lyric: config.lyric ?? '[00:00.00] 作曲 : 演奏者\n[00:05.00]纯音乐，请欣赏\n' } };
    } else if (url.includes('/detail')) payload = { songs: [song()] };
    else {
      streams++; payload = config.stream ? await config.stream(streams) : { data: [{ id: 1, url: 'https://fixture.invalid/full', time: 200000, code: 200, freeTrialInfo: null }] };
    }
    return { ok: true, json: async () => payload };
  };
  const mocks = {
    '@react-native-async-storage/async-storage': { default: { getItem: async () => null, removeItem: async () => {} } },
    '../storage/secretStore': { getSecretItem: async () => null },
    '../sync/misc/vault/syncVaultExportableSessionRegistry': { NETEASE_MUSIC_U_SECRET_KEY: 'synthetic' },
    '../sync/misc/vault/syncVaultExportableSessionsStorageBridge': { setVaultExportableSessionSecret: async () => {}, deleteVaultExportableSessionSecret: async () => {} },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', 'fetch', 'setTimeout', 'clearTimeout', ts.transpileModule(fs.readFileSync('src/music/neteaseMusic.ts', 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.CommonJS } }).outputText)(
    id => { assert.ok(id in mocks, id); return mocks[id]; }, mod, mod.exports, fetch,
    config.clock?.setTimeout ?? setTimeout, config.clock?.clearTimeout ?? clearTimeout);
  return { api: mod.exports, queries, streams: () => streams, lyrics: () => lyrics };
}
async function main() {
  for (const bodyPending of [false, true]) {
    let fire, ready = false, cleared = 0;
    const clock = {
      setTimeout(callback, delay) { assert.equal(delay, 10000); fire = callback; return 1; },
      clearTimeout(id) { assert.equal(id, 1); cleared++; },
    };
    const f = fixture({ clock, fetch: async (_url, init) => {
      const pending = () => new Promise((_resolve, reject) => {
        ready = true;
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('synthetic timeout'), { name: 'AbortError' })), { once: true });
      });
      return bodyPending ? { ok: true, json: pending } : pending();
    } });
    const result = f.api.getMusicStreamUrl('1', 200000);
    const rejected = assert.rejects(result, error => error.name === 'AbortError');
    while (!ready) await new Promise(resolve => setImmediate(resolve));
    fire(); await rejected; assert.equal(cleared, 1); groups++;
  }
  for (const patch of [{ freeTrialInfo: { start: 0, end: 30 } }, { time: 30000 }, { time: undefined },
    { code: 403 }, { url: '' }, { url: 'javascript:bad' }, { id: 999 }]) {
    const f = fixture({ stream: () => ({ data: [{ id: 1, url: 'https://fixture.invalid/x', time: 200000, code: 200, ...patch }] }) });
    await assert.rejects(() => f.api.getMusicStreamUrl('1', 200000));
    await assert.rejects(() => f.api.getMusicStreamUrl('1', 200000));
    assert.equal(f.streams(), 2, 'failed streams never cache'); groups++;
  }
  const full = fixture();
  await full.api.getMusicStreamUrl('1'); await full.api.getMusicStreamUrl('1'); assert.equal(full.streams(), 1);
  await full.api.saveNeteaseMusicU('synthetic'); await full.api.getMusicStreamUrl('1'); assert.equal(full.streams(), 2);
  await full.api.saveNeteaseMusicU(''); await full.api.getMusicStreamUrl('1'); assert.equal(full.streams(), 3); groups++;
  let release;
  const race = fixture({ stream: async () => { await new Promise(resolve => { release = resolve; });
    return { data: [{ id: 1, url: 'https://fixture.invalid/x', time: 200000 }] }; } });
  const pending = race.api.getMusicStreamUrl('1', 200000);
  while (!release) await new Promise(resolve => setImmediate(resolve));
  await race.api.saveNeteaseMusicU('new-account'); release(); await assert.rejects(() => pending); groups++;
  for (const lyric of ['', '[00:01]我在唱歌', '[00:01]纯音乐，请欣赏\n[00:02]随后又唱了', '[00:01]钢琴 lofi']) {
    const f = fixture({ lyric });
    await assert.rejects(() => f.api.requestMusicCandidates('测试曲', { version: '纯音乐' }));
    assert.equal(f.streams(), 0); groups++;
  }
  const pure = fixture();
  assert.equal((await pure.api.requestMusicCandidates('测试曲 演奏者', { version: '纯音乐', expectedTitle: '测试曲', expectedArtist: '演奏者' })).song.id, '1');
  assert.ok(pure.lyrics() > 0); groups++;
  const retry = fixture({ search: keyword => keyword.includes('纯音乐') ? [] : [song()], lyric: '[00:00]我在唱歌' });
  await assert.rejects(() => retry.api.requestMusicCandidates('测试曲', { version: '纯音乐' }));
  assert.ok(retry.queries.includes('测试曲')); assert.equal(retry.streams(), 0, 'simplified retry still enforces version'); groups++;
  for (const entry of [song(1, '别的曲'), song(1, '测试曲', '别的演奏者'), song(1, '测试曲 Remix')]) {
    const f = fixture({ search: () => [entry] });
    await assert.rejects(() => f.api.requestMusicCandidates('测试曲 演奏者', { version: '原版', expectedTitle: '测试曲', expectedArtist: '演奏者' }));
    assert.equal(f.streams(), 0); groups++;
  }
  const vocal = fixture({ lyric: '[00:00]我在唱歌' });
  assert.equal((await vocal.api.requestMusicCandidates('测试曲', { version: '原版' })).song.id, '1');
  assert.equal(vocal.lyrics(), 0); groups++;
  const legacy = fixture({ lyric: '[00:00]我在唱歌' });
  assert.equal((await legacy.api.requestMusicCandidates('测试曲')).song.id, '1');
  assert.equal(legacy.lyrics(), 0, 'missing version never silently forces instrumental'); groups++;
  console.log(`Music version/full-stream production service: ${groups} groups passed (isolated HTTP and account storage).`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
