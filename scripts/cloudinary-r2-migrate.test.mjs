import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compareCms, listImages, runPilot } from './cloudinary-r2-migrate.mjs';

const cloud = 'dr0lghkx2';
const delivery = 'https://res.cloudinary.com/' + cloud + '/image/upload/';
const png = Buffer.from('89504e470d0a1a0a0102', 'hex');
const assets = Array.from({ length: 3 }, (_, i) => ({
 id: String(i + 1).repeat(32), publicId: 'arena/image' + i, type: 'upload', version: 123,
 format: 'png', bytes: png.length, restricted: false, url: delivery + 'v123/arena/image' + i + '.png',
}));
const cms = {
 media: [
  { id: 1, filename: 'cover.png', cloudinary_url: assets[0].url, original_url: delivery + 'v122/arena/image0.png' },
  { id: 2, filename: 'gallery.png', original_url: assets[1].url },
 ],
 contents: [{
  kind: 'post', id: 4, status: 'published', cover: '/media/cover.png', slug: 'story', excerpt: '',
  content: '<img src="' + delivery + 'f_auto,q_auto,w_640/v123/arena/image2.webp"><img src="' + delivery + 'v123/absent.png">',
 }],
 galleryItems: [{ album_id: 'a', media_id: 2, published: 1 }],
};
const comparison = compareCms(assets, cms);
const manifest = { schema: 1, cloud, assets, ...comparison };
const ids = assets.map(asset => asset.id);

function providerAsset(asset) {
 return {
  asset_id: asset.id, public_id: asset.publicId, resource_type: 'image', type: asset.type, version: asset.version,
  format: asset.format, bytes: asset.bytes, secure_url: asset.url, status: 'active', access_mode: 'public',
 };
}

test('inventory retries temporary errors, follows cursor and preserves restricted assets', async () => {
 const env = { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: 'fake', CLOUDINARY_API_SECRET: 'fake' };
 const pauses = [];
 const requests = [];
 const results = [
  new Response(null, { status: 429, headers: { 'retry-after': '1' } }),
  new Response(null, { status: 503 }),
  Response.json({ total_count: 2, resources: [providerAsset(assets[0])], next_cursor: 'second' }),
  Response.json({ total_count: 2, resources: [{ ...providerAsset(assets[1]), access_control: [{ access_type: 'token' }] }] }),
 ];
 const listed = await listImages(env, {
  pause: async ms => pauses.push(ms),
  fetcher: async (_, options) => {
   requests.push(JSON.parse(options.body));
   return results.shift();
  },
 });
 assert.deepEqual(pauses, [1000, 1000]);
 assert.deepEqual(requests.map(item => item.next_cursor), [undefined, undefined, undefined, 'second']);
 assert.deepEqual(listed, [assets[0], { ...assets[1], restricted: true }]);
 await assert.rejects(listImages(env, {
  fetcher: async () => Response.json({ total_count: 2, resources: [providerAsset(assets[0])] }),
 }), /inventory is incomplete/);
 await assert.rejects(listImages(env, {
  fetcher: async () => Response.json({ total_count: 1, resources: [], next_cursor: 'repeat' }),
 }), /repeated an inventory cursor/);
});

test('CMS inventory resolves transformations and records missing and historical originals', () => {
 assert.deepEqual(comparison.unmatched.map(ref => ref.reason), ['different_version', 'no_original_match']);
 assert.deepEqual(comparison.references.filter(ref => ref.published).map(ref => [ref.kind, ref.assetId]),
  [['cover', ids[0]], ['body', ids[2]], ['gallery', ids[1]]]);
 const unreferenced = { ...assets[0], id: 'a'.repeat(32), publicId: 'unused' };
 assert.deepEqual(compareCms([...assets, unreferenced], cms).cloudinaryOnly, [unreferenced.id]);
});

function mockStorage() {
 const objects = new Map();
 return {
  objects,
  read: async key => objects.get(key) ?? null,
  async put(key, file, mime) {
   if (objects.has(key)) return false;
   const bytes = await readFile(file);
   objects.set(key, { bytes, size: bytes.length, mime });
   return true;
  },
 };
}

test('pilot verifies stored files and resumes after a partial upload', async () => {
 const storage = mockStorage();
 const read = async () => png;
 const report = [];
 let requests = 0;
 const put = storage.put.bind(storage);
 storage.put = (...args) => {
  if (++requests === 2) throw new Error('Interrupted upload');
  return put(...args);
 };
 const run = () => runPilot(manifest, ids, storage, { fetchOriginal: read, report: value => report.push(value) });
 await assert.rejects(run(), /Interrupted upload/);
 await run();
 await run();
 assert.deepEqual(report.map(item => item.status), [
  'uploaded', 'already_verified', 'uploaded', 'uploaded',
  'already_verified', 'already_verified', 'already_verified',
 ]);
 assert.equal(requests, 4);
 assert.equal(storage.objects.size, 3);
 assert.equal(new Set(report.map(item => item.sha256)).size, 1);
});

test('pilot reports same-size conflicts and rejects restricted images before writing', async () => {
 const storage = mockStorage();
 const bad = Buffer.from(png);
 bad[bad.length - 1] ^= 1;
 const key = 'originals/' + ids[0] + '/123.png';
 storage.objects.set(key, { bytes: bad, size: png.length, mime: 'image/png' });
 await assert.rejects(runPilot(manifest, ids, storage, { fetchOriginal: async () => png }), /R2 conflict/);
 assert.equal(storage.objects.get(key).bytes, bad);

 await assert.rejects(runPilot({ ...manifest, assets: [{ ...assets[0], restricted: true }, ...assets.slice(1)] },
  ids, storage, { fetchOriginal: async () => assert.fail('restricted source was requested') }), /not eligible/);
});
