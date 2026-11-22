// Inventory: Node 24+, CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET, and a read-only
// SQLite snapshot. Redirect stdout to a private file outside the checkout.
// Set ARENA_R2_RUN_STDIN=1 only when running the script itself via node's stdin.
// Pilot: Node 18+, rclone, curl, and R2_ENDPOINT/R2_ACCESS_KEY_ID/SECRET_ACCESS_KEY
// limited to the private arenaturka-media-pilot bucket. IDs are cover, gallery, body.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
const bucket = 'arenaturka-media-pilot';
const cloud = 'dr0lghkx2';
const maxPilotBytes = 20 * 1024 * 1024;
const imageMimes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

async function request(url, options, read, { fetcher = fetch, pause = delay } = {}) {
 for (let attempt = 0; ; attempt++) {
  let response;
  try {
   response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
   if (response.ok) return await read(response);
  } catch (error) {
   if (attempt === 3 || !['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)) throw error;
  }
  if (response && !response.ok) {
   await response.body?.cancel();
   if (attempt === 3 || (response.status !== 429 && response.status < 500)) {
    throw new Error('Cloudinary HTTP ' + response.status);
   }
  }
  const retryAfter = response?.headers.get('retry-after');
  const retryMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 500 * 2 ** attempt;
  if (retryMs > 30000) throw new Error('Cloudinary requested a longer retry interval. Run again after the limit resets.');
  await pause(retryMs);
 }
}

export async function listImages(env, dependencies) {
 if (env.CLOUDINARY_CLOUD_NAME !== cloud || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
  throw new Error('ArenaTurka Cloudinary credentials are unavailable');
 }
 const basic = Buffer.from(env.CLOUDINARY_API_KEY + ':' + env.CLOUDINARY_API_SECRET).toString('base64');
 const headers = { authorization: 'Basic ' + basic, 'content-type': 'application/json' };
 const assets = new Map();
 const cursors = new Set();
 let nextCursor;
 let providerTotal;
 do {
  const body = JSON.stringify({
   expression: 'resource_type:image AND status:active', max_results: 500,
   sort_by: [{ public_id: 'asc' }], ...(nextCursor ? { next_cursor: nextCursor } : {}),
  });
  const page = await request('https://api.cloudinary.com/v1_1/' + cloud + '/resources/search',
   { method: 'POST', headers, body }, response => response.json(), dependencies);
  if (!Array.isArray(page.resources) || !Number.isSafeInteger(page.total_count) || page.total_count < 0 ||
      (page.next_cursor !== undefined && typeof page.next_cursor !== 'string')) {
   throw new Error('Invalid Cloudinary inventory response');
  }
  providerTotal ??= page.total_count;
  if (page.total_count !== providerTotal) throw new Error('The Cloudinary inventory changed while paging. Run again.');
  for (const row of page.resources) {
   if (!row.asset_id || !row.public_id || row.resource_type !== 'image' || !row.type ||
       !Number.isSafeInteger(row.bytes) || row.bytes < 0 || assets.has(row.asset_id)) {
    throw new Error('Invalid or duplicate Cloudinary image in inventory');
   }
   assets.set(row.asset_id, {
    id: row.asset_id, publicId: row.public_id, version: row.version ?? null, type: row.type,
    format: row.format ?? null, bytes: row.bytes, url: row.secure_url ?? null,
    restricted: row.type !== 'upload' || row.access_mode !== 'public' ||
      Boolean(row.access_control?.length) || row.status !== 'active',
   });
  }
  nextCursor = page.next_cursor;
  if (nextCursor && cursors.has(nextCursor)) throw new Error('Cloudinary repeated an inventory cursor');
  cursors.add(nextCursor);
 } while (nextCursor);
 if (assets.size !== providerTotal) throw new Error('Cloudinary inventory is incomplete');
 return [...assets.values()];
}

function cloudPath(value) {
 try {
  const url = new URL(value.startsWith('//') ? 'https:' + value : value);
  if (!['http:', 'https:'].includes(url.protocol) || url.host !== 'res.cloudinary.com' || url.username || url.password) return null;
  const [name, resource, type, ...path] = decodeURIComponent(url.pathname.slice(1)).split('/');
  if (name !== cloud || resource !== 'image' || !type || !path.length) return null;
  return { type, path };
 } catch {
  return null;
 }
}

function originalResolver(assets) {
 const byName = new Map(assets.map(asset => [asset.type + '/' + asset.publicId, asset]));
 return value => {
  const delivery = cloudPath(value);
  if (!delivery) return null;
  const { type, path } = delivery;
  const last = path.length - 1;
  const extension = /\.[a-z0-9]+$/i;
  let version;
  for (let offset = 0; offset <= last; offset++) {
   const parts = path.slice(offset);
   const withExtension = parts.join('/');
   const withoutExtension = withExtension.replace(extension, '');
   const asset = byName.get(type + '/' + withoutExtension) ?? byName.get(type + '/' + withExtension);
   if (asset) {
    if (version && version !== 1 && asset.version !== version) return { reason: 'different_version' };
    return { asset };
   }
   if (offset === last) break;
   if (/^v\d+$/.test(path[offset])) {
    version = Number(path[offset].slice(1));
   } else if (version || !/^(?:[a-z]{1,3}_|\$|if_|\.|t_)/.test(path[offset])) {
    break;
   }
  }
  return { reason: 'no_original_match' };
 };
}

function withCmsSnapshot(db) {
 db.exec('BEGIN');
 try {
  return {
   media: db.prepare('SELECT id, filename, cloudinary_url, original_url FROM media ORDER BY id').all(),
   contents: db.prepare(`
    SELECT 'post' AS kind, id, slug, status, cover, content, excerpt FROM posts
    UNION ALL
    SELECT 'page', id, slug, status, NULL, content, '' FROM pages
    ORDER BY kind, id`).all(),
   galleryItems: db.prepare(`
    SELECT i.album_id, i.media_id,
      EXISTS (SELECT 1 FROM media_album_usage u
        LEFT JOIN posts p ON u.kind = 'post' AND p.id = u.entity_id
        LEFT JOIN pages g ON u.kind = 'page' AND g.id = u.entity_id
        WHERE u.album_id = i.album_id AND u.revision = 0 AND coalesce(p.status, g.status) = 'published'
      ) AS published
    FROM media_album_items i ORDER BY i.album_id, i.position`).all(),
  };
 } finally {
  db.exec('ROLLBACK');
 }
}

export function compareCms(assets, { media, contents, galleryItems }) {
 const resolveOriginal = originalResolver(assets);
 const references = [];
 const unmatched = [];
 const byFilename = new Map(media.map(row => [row.filename, row]));
 const byId = new Map(media.map(row => [row.id, row]));
 const localAssetIds = new Map();

 function record(url, reference) {
  const result = resolveOriginal(url);
  if (result?.asset) {
   const assetId = result.asset.id;
   references.push({ ...reference, url, assetId });
   return assetId;
  }
  if (result) unmatched.push({ ...reference, url, reason: result.reason });
  return null;
 }

 for (const row of media) {
  const usage = { kind: 'media', mediaId: row.id };
  const current = row.cloudinary_url && record(row.cloudinary_url, { ...usage, column: 'cloudinary_url' });
  const original = row.original_url && record(row.original_url, { ...usage, column: 'original_url' });
  const primary = row.cloudinary_url && cloudPath(row.cloudinary_url) ? current : original;
  if (primary) localAssetIds.set(row.id, primary);
 }

 function contentReference(url, reference) {
  const local = /^(?:(?:https?:)?\/\/(?:www\.)?arenaturka\.com)?\/media\/([^/?#]+)(?:[?#].*)?$/i.exec(url);
  if (!local) return record(url, { ...reference, direct: true });
  const row = byFilename.get(local[1]);
  if (!row) {
   unmatched.push({ ...reference, url, reason: 'missing_media_row' });
   return;
  }
  const assetId = localAssetIds.get(row.id);
  if (assetId) references.push({ ...reference, url, mediaId: row.id, assetId, direct: false });
 }

 for (const { kind, id, slug, status, cover, content, excerpt } of contents) {
  const usage = { contentKind: kind, contentId: id, slug, published: status === 'published' };
  if (cover) contentReference(cover, { ...usage, kind: 'cover' });
  for (const [field, value] of [['body', content], ['excerpt', excerpt]]) {
   const decoded = value.replaceAll('\\/', '/').replace(/&amp;|&#38;|&#x26;/gi, '&');
   const urls = decoded.match(/(?:https?:)?\/\/[^\s"'<>\\]+|\/media\/[^\s"'<>\\,]+/g) ?? [];
   for (const url of new Set(urls)) contentReference(url.replace(/[,);]+$/, ''), { ...usage, kind: field });
  }
 }
 for (const item of galleryItems) {
  const assetId = localAssetIds.get(item.media_id);
  const usage = { kind: 'gallery', albumId: item.album_id, mediaId: item.media_id, published: Boolean(item.published) };
  if (assetId) references.push({ ...usage, assetId });
  else if (!byId.has(item.media_id)) unmatched.push({ ...usage, reason: 'missing_media_row' });
 }

 const referenced = new Set(references.map(reference => reference.assetId));
 const cloudinaryOnly = assets.filter(asset => !referenced.has(asset.id)).map(asset => asset.id);
 return { references, unmatched, cloudinaryOnly, cmsMediaCount: media.length, cmsGalleryItemCount: galleryItems.length };
}

function sha256(bytes) {
 return createHash('sha256').update(bytes).digest('hex');
}

function originalMime(bytes) {
 if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
 if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
 if (/^GIF8[79]a/.test(bytes.toString('ascii', 0, 6))) return 'image/gif';
 if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
 if (bytes.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(bytes.toString('ascii', 8, 32))) return 'image/avif';
 return null;
}

async function download(asset, expectedMime) {
 return request(asset.url, {}, async response => {
  if (response.headers.get('content-type')?.split(';')[0] !== expectedMime) throw new Error('Cloudinary MIME mismatch');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
   size += chunk.length;
   if (size > asset.bytes) throw new Error('Cloudinary download exceeds inventory size');
   chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
 });
}

function curlStatus(url, file, mime, hash, env) {
 return new Promise((resolve, reject) => {
  // Send credentials on stdin so they do not appear in the process arguments.
  const credentials = env.R2_ACCESS_KEY_ID + ':' + env.R2_SECRET_ACCESS_KEY;
  const child = execFile('curl', [
   '--disable', '--config', '-', '--silent', '--max-time', '60', '--output', '/dev/null',
   '--write-out', '%{http_code}', '--aws-sigv4', 'aws:amz:auto:s3',
   '--header', 'If-None-Match: *', '--header', 'Content-Type: ' + mime,
   '--header', 'x-amz-content-sha256: ' + hash, '--upload-file', file, url,
  ], { env: { PATH: env.PATH }, timeout: 65000 }, (error, stdout) => {
   if (error) reject(new Error('R2 conditional upload request failed'));
   else resolve(Number(stdout));
  });
  child.stdin.on('error', () => {});
  child.stdin.end('user = "' + credentials + '"\n');
 });
}

export function rcloneStorage(env) {
 if (!/^https:\/\/[a-f0-9]{32}(?:\.eu)?\.r2\.cloudflarestorage\.com$/.test(env.R2_ENDPOINT ?? '') ||
     !/^[a-zA-Z0-9]+$/.test(env.R2_ACCESS_KEY_ID ?? '') ||
     !/^[a-zA-Z0-9]+$/.test(env.R2_SECRET_ACCESS_KEY ?? '')) {
  throw new Error('R2 pilot credentials are unavailable or invalid');
 }
 // Isolate the destination from ambient rclone config and options.
 const rcloneEnv = {
  PATH: env.PATH,
  RCLONE_CONFIG_PILOT_TYPE: 's3', RCLONE_CONFIG_PILOT_PROVIDER: 'Cloudflare',
  RCLONE_CONFIG_PILOT_ENDPOINT: env.R2_ENDPOINT, RCLONE_CONFIG_PILOT_REGION: 'auto',
  RCLONE_CONFIG_PILOT_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID,
  RCLONE_CONFIG_PILOT_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY,
  RCLONE_CONFIG_PILOT_NO_CHECK_BUCKET: 'true',
 };
 const run = (args, encoding = 'utf8') => exec('rclone', [
  '--config', '/dev/null', '--retries', '1', '--low-level-retries', '1', ...args,
 ], { env: rcloneEnv, encoding, timeout: 60000, maxBuffer: maxPilotBytes + 65536 });
 const target = key => 'pilot:' + bucket + '/' + key;
 return {
  async read(key) {
   let metadata;
   try {
    const { stdout } = await run(['lsjson', '--stat', target(key)]);
    metadata = JSON.parse(stdout);
   } catch (error) {
    if (error.code === 3 || error.code === 4) return null;
    throw new Error('R2 object lookup failed. Check bucket access and endpoint.');
   }
   if (!metadata || metadata.IsDir) return null;
   if (metadata.Size > maxPilotBytes) throw new Error('R2 object exceeds the pilot read limit');
   try {
    const { stdout } = await run(['cat', target(key)], 'buffer');
    return { bytes: stdout, mime: metadata.MimeType, size: metadata.Size };
   } catch {
    throw new Error('R2 object read failed: ' + key);
   }
  },
  async put(key, file, mime, hash) {
   // The production rclone version does not forward custom upload headers for S3.
   const status = await curlStatus(env.R2_ENDPOINT + '/' + bucket + '/' + key, file, mime, hash, env);
   if (status === 412) return false;
   if (status !== 200) throw new Error('R2 conditional upload returned HTTP ' + status);
   return true;
  },
 };
}

function pilotAssets(manifest, ids) {
 if (manifest.schema !== 1 || manifest.cloud !== cloud || ids.length !== 3 || new Set(ids).size !== 3) {
  throw new Error('Pilot requires an ArenaTurka inventory and three distinct asset IDs');
 }
 const roles = ['cover', 'gallery', 'body'];
 return ids.map((id, index) => {
  const role = roles[index];
  const asset = manifest.assets.find(row => row.id === id);
  const mime = Object.hasOwn(imageMimes, asset?.format) ? imageMimes[asset.format] : null;
  const delivery = asset?.url && cloudPath(asset.url);
  if (!asset || asset.restricted !== false || asset.type !== 'upload' || delivery?.type !== 'upload' ||
      !asset.url.startsWith('https://') || !Number.isSafeInteger(asset.version) || asset.version <= 1 ||
      delivery.path.join('/') !== 'v' + asset.version + '/' + asset.publicId + '.' + asset.format ||
      !/^[a-f0-9]{32}$/.test(id) || !mime || !Number.isSafeInteger(asset.bytes) ||
      asset.bytes <= 0 || asset.bytes > maxPilotBytes ||
      !manifest.references.some(ref => ref.assetId === id && ref.published &&
       ref.kind === role && (role !== 'body' || ref.direct))) {
   throw new Error('Asset is not eligible for a published-image pilot: ' + id);
  }
  return { asset, mime };
 });
}

export async function runPilot(manifest, ids, storage, { fetchOriginal = download, report = () => {} } = {}) {
 const assets = pilotAssets(manifest, ids);
 const directory = await mkdtemp(join(tmpdir(), 'arena-r2-pilot-'));
 try {
  for (const { asset, mime } of assets) {
   const bytes = await fetchOriginal(asset, mime);
   if (bytes.length !== asset.bytes || originalMime(bytes) !== mime) throw new Error('Cloudinary original does not match inventory: ' + asset.id);
   const hash = sha256(bytes);
   const key = 'originals/' + asset.id + '/' + asset.version + '.' + asset.format;
   let existing = await storage.read(key);
   let uploaded = false;
   if (!existing) {
    const file = join(directory, asset.id + '.' + asset.format);
    await writeFile(file, bytes, { mode: 0o600, flag: 'wx' });
    uploaded = await storage.put(key, file, mime, hash);
    existing = await storage.read(key);
   }
   if (!existing || existing.size !== bytes.length || existing.bytes.length !== bytes.length ||
       existing.mime !== mime || sha256(existing.bytes) !== hash) {
    throw new Error('R2 conflict or verification failure: ' + key);
   }
   report({ key, status: uploaded ? 'uploaded' : 'already_verified', bytes: bytes.length, sha256: hash, mime });
  }
 } finally {
  await rm(directory, { recursive: true, force: true });
 }
}

async function main([command, input, ...args]) {
 if (command === 'inventory' && input && args.length === 0) {
  const assets = await listImages(process.env);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(input, { readOnly: true });
  try {
   const comparison = compareCms(assets, withCmsSnapshot(db));
   const summary = {
    originals: assets.length, bytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
    restrictedOrNonUpload: assets.filter(asset => asset.restricted).length,
    cloudinaryOnly: comparison.cloudinaryOnly.length, unmatchedReferences: comparison.unmatched.length,
    matchedReferences: comparison.references.length,
    cmsMediaCount: comparison.cmsMediaCount, cmsGalleryItemCount: comparison.cmsGalleryItemCount,
   };
   console.log(JSON.stringify({ schema: 1, cloud, generatedAt: new Date().toISOString(), summary, assets, ...comparison }));
  } finally {
   db.close();
  }
 } else if (command === 'pilot' && input && args.length === 3) {
  const manifest = JSON.parse(await readFile(input === '-' ? '/dev/stdin' : input, 'utf8'));
  await runPilot(manifest, args, rcloneStorage(process.env), { report: result => console.log(JSON.stringify(result)) });
 } else {
  throw new Error('Usage: inventory <sqlite-file> | pilot <inventory.json> <cover-asset-id> <gallery-asset-id> <body-asset-id>');
 }
}

const standalone = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const pipedScript = process.argv[1] === '-' && process.env.ARENA_R2_RUN_STDIN === '1';
if (standalone || pipedScript) {
 main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}
