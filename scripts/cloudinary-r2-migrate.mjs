// Inventory: Node 24+, Cloudinary API credentials, and a read-only SQLite snapshot.
// Full production migration: run inside the app container with its R2 and Cloudinary
// environment, and `/data/arena.sqlite`; the resumable checkpoint stays private in /data.
// Pilot: Node 18+, rclone, curl, and credentials limited to the private pilot bucket.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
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
    if (version && version !== 1 && asset.version !== version) return { asset, version, reason: 'different_version' };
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
  if (result?.asset && result.reason !== 'different_version') {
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

function migrationMime(bytes) {
 const detected = originalMime(bytes);
 if (detected) return detected;
 if (bytes.subarray(0, 5).toString('ascii') === '<?xml' || bytes.subarray(0, 4).toString('ascii') === '<svg') return 'image/svg+xml';
 return null;
}

function migrationUrl(hash, mime) {
 const extension = { 'image/jpeg':'jpg', 'image/png':'png', 'image/gif':'gif', 'image/webp':'webp', 'image/avif':'avif' }[mime];
 if (!extension) throw new Error('Unsupported Cloudinary image format');
 return 'https://media.arenaturka.com/media/' + hash.slice(0, 24) + '.' + extension;
}

function cloudinaryImageUrl(value, format) {
 const url = new URL(value);
 const prefix = '/' + cloud + '/image/upload/';
 if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.username || url.password || url.search || url.hash || !url.pathname.includes(prefix)) return null;
 if (format === 'png') url.pathname = url.pathname.replace(prefix, prefix + 'f_png/');
 return url.href;
}

async function migrationDownload(asset) {
 const svg = asset.format === 'svg';
 const url = cloudinaryImageUrl(asset.url, svg ? 'png' : null);
 if (!url) throw new Error('Cloudinary image URL is invalid');
 const bytes = await request(url, {}, async response => {
  const expected = svg ? 'image/png' : imageMimes[asset.format];
  if (!expected || response.headers.get('content-type')?.split(';')[0] !== expected) throw new Error('Cloudinary MIME mismatch');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
   size += chunk.length;
   if (size > Math.max(asset.bytes * 4, 32 * 1024 * 1024)) throw new Error('Cloudinary download exceeds the migration safety limit');
   chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
 });
 if (migrationMime(bytes) !== (svg ? 'image/png' : imageMimes[asset.format])) throw new Error('Cloudinary image signature mismatch');
 if (!svg && bytes.length !== asset.bytes) throw new Error('Cloudinary size mismatch');
 return bytes;
}

async function saveMigrationState(path, state) {
 const temporary = path + '.tmp';
 await writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
 await chmod(temporary, 0o600);
 await rename(temporary, path);
}

async function withSqliteWrite(db, write, pause = delay) {
 for (let attempt = 0; ; attempt++) {
  try {
   db.exec('BEGIN IMMEDIATE');
   try {
    const result = write();
    db.exec('COMMIT');
    return result;
   } catch (error) {
    db.exec('ROLLBACK');
    throw error;
   }
  } catch (error) {
   if (db.isTransaction || !/SQLITE_BUSY|database is locked/i.test(error.message) || attempt >= 5) throw error;
   await pause(Math.min(5000, 250 * 2 ** attempt));
  }
 }
}

async function migrateAll(databasePath) {
 const statePath = process.env.ARENA_R2_MIGRATION_STATE || '/data/.cloudinary-r2-migration.json';
 const assets = await listImages(process.env);
 if (assets.some(asset => asset.restricted)) throw new Error('The Cloudinary inventory contains restricted images; migration stopped');
 if (databasePath && databasePath !== '/data/arena.sqlite') throw new Error('Production migration must use /data/arena.sqlite');
 const { uploadR2Image, isR2MediaUrl, isCloudinaryUrl } = await import('../src/lib/media.mjs');
 const { db: appDb, all: appAll, one: appOne, run: appRun } = await import('../src/lib/db.mjs');
 // The application keeps busy_timeout at zero. Migration runs in its own
 // process, so allow short live-site writes to finish without changing app behavior.
 appDb.exec('PRAGMA busy_timeout=5000');
 const unreferenced = new Set(compareCms(assets, withCmsSnapshot(appDb)).cloudinaryOnly);
 const state = { schema: 1, phase: 'copy', completed: {} };
 try {
  Object.assign(state, JSON.parse(await readFile(statePath, 'utf8')));
  if (state.schema !== 1 || !state.completed || typeof state.completed !== 'object') throw new Error('Invalid Cloudinary migration checkpoint');
 } catch (error) {
  if (error.code !== 'ENOENT') throw error;
 }
 const urls = new Map();
 state.unavailable ??= {};
 let copied = 0, skipped = 0, unavailable = 0, bytesTotal = 0;
 for (const asset of assets) {
  const previous = state.completed[asset.id];
  if (previous && previous.version === asset.version && previous.sourceBytes === asset.bytes && /^[a-f0-9]{64}$/.test(previous.sha256 || '') && isR2MediaUrl(previous.url)) {
   urls.set(asset.id, previous.url); skipped++; continue;
  }
  const missing = state.unavailable[asset.id];
  if (missing && missing.version === asset.version && missing.sourceBytes === asset.bytes && unreferenced.has(asset.id)) {
   unavailable++; continue;
  }
  let bytes;
  try {
   bytes = await migrationDownload(asset);
  } catch (error) {
   if (error.message !== 'Cloudinary HTTP 404' || !unreferenced.has(asset.id)) throw error;
   state.unavailable[asset.id] = { version: asset.version, sourceBytes: asset.bytes, reason: 'cloudinary_404_unreferenced' };
   unavailable++;
   await saveMigrationState(statePath, state);
   console.log(JSON.stringify({ phase:'copy', copied, skipped, unavailable, total:assets.length, bytes:bytesTotal }));
   continue;
  }
  const hash = sha256(bytes), mime = migrationMime(bytes), url = migrationUrl(hash, mime);
  const uploaded = await uploadR2Image(bytes, { hash, mime, env: process.env });
  if (uploaded !== url) throw new Error('R2 returned an unexpected public URL');
  const verification = await request(url, { headers: { accept: '*/*' } }, async response => {
   if (response.headers.get('content-type')?.split(';')[0] !== mime) throw new Error('R2 public MIME verification failed');
   const chunks = []; let size = 0;
   for await (const chunk of response.body) { size += chunk.length; if (size > bytes.length) throw new Error('R2 public object exceeds its source size'); chunks.push(chunk); }
   const actual = Buffer.concat(chunks, size);
   if (actual.length !== bytes.length || sha256(actual) !== hash) throw new Error('R2 public object failed SHA-256 verification');
   return true;
  });
  if (!verification) throw new Error('R2 public verification failed');
  state.completed[asset.id] = { version: asset.version, sourceBytes: asset.bytes, bytes: bytes.length, sha256: hash, url };
  urls.set(asset.id, url); copied++; bytesTotal += bytes.length;
  if (copied % 100 === 0) {
   await saveMigrationState(statePath, state);
   console.log(JSON.stringify({ phase:'copy', copied, skipped, total:assets.length, bytes:bytesTotal }));
  }
 }
 await saveMigrationState(statePath, state);

 const resolve = originalResolver(assets);
 function replaceUrl(value, reference) {
  if (typeof value !== 'string' || !value) return value;
  return value.replace(/(?:https?:)?(?:\\?\/\\?\/)?res\.cloudinary\.com\/[^\s"'<>\\)]+/gi, raw => {
   const clean = raw.replaceAll('\\/', '/').replace(/&amp;|&#38;|&#x26;/gi, '&').replace(/[),.;]+$/, '');
   const normalized = clean.startsWith('//') ? 'https:' + clean : clean.startsWith('res.cloudinary.com/') ? 'https://' + clean : clean;
   const found = resolve(normalized);
   const expectedHash = found?.asset?.publicId.match(/^arenaturka\/astro\/([a-f0-9]{64})$/)?.[1];
   if (!found?.asset || found.reason === 'different_version' && (!expectedHash || state.completed[found.asset.id]?.sha256 !== expectedHash)) {
    throw new Error('Unmatched Cloudinary URL in current CMS data (' + reference + ')');
   }
   const url = urls.get(found.asset.id);
   if (!url) throw new Error('Cloudinary asset was not copied (' + reference + ')');
   return url;
  });
 }

 function currentContent(kind) {
  return kind === 'post'
   ? appAll("SELECT p.id,p.cover,p.content,p.excerpt,v.version FROM posts p JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id WHERE p.cover LIKE '%res.cloudinary.com%' OR p.content LIKE '%res.cloudinary.com%' OR p.excerpt LIKE '%res.cloudinary.com%' ORDER BY p.id")
   : appAll("SELECT p.id,p.content,v.version FROM pages p JOIN content_versions v ON v.kind='page' AND v.entity_id=p.id WHERE p.content LIKE '%res.cloudinary.com%' ORDER BY p.id");
 }
 // Resolve every live URL before writing any CMS rows, so an inventory gap
 // cannot leave the database only partly migrated.
 for (const kind of ['post', 'page']) for (const row of currentContent(kind)) {
  if (kind === 'post') {
   replaceUrl(row.cover, kind + ':' + row.id + ':cover');
   replaceUrl(row.content, kind + ':' + row.id + ':content');
   replaceUrl(row.excerpt, kind + ':' + row.id + ':excerpt');
  } else replaceUrl(row.content, kind + ':' + row.id + ':content');
 }
 for (const row of appAll("SELECT * FROM media WHERE cloudinary_url LIKE '%res.cloudinary.com%' OR original_url LIKE '%res.cloudinary.com%'")) {
  const source = isCloudinaryUrl(row.cloudinary_url) ? row.cloudinary_url : row.original_url;
  if (isCloudinaryUrl(source)) replaceUrl(source, 'media:' + row.id);
 }
 for (const kind of ['post', 'page']) {
  let rows = currentContent(kind), migrated = 0;
  while (rows.length) {
   const batch = rows.splice(0, 25);
   await withSqliteWrite(appDb, () => {
    const changeId = createHash('sha256').update(kind + ':' + Date.now() + ':' + Math.random()).digest('hex').slice(0, 32);
    appRun('INSERT INTO content_write_context VALUES(1,?,?,?,?,?)', kind, 0, changeId, 'system', 'cloudinary-r2-migration');
    for (const selected of batch) {
     const fresh = kind === 'post' ? appOne('SELECT * FROM posts WHERE id=?', selected.id) : appOne('SELECT * FROM pages WHERE id=?', selected.id);
     if (!fresh) continue;
     const fields = kind === 'post'
      ? { cover:replaceUrl(fresh.cover, kind + ':' + fresh.id + ':cover'), content:replaceUrl(fresh.content, kind + ':' + fresh.id + ':content'), excerpt:replaceUrl(fresh.excerpt, kind + ':' + fresh.id + ':excerpt') }
      : { content:replaceUrl(fresh.content, kind + ':' + fresh.id + ':content') };
     const columns = Object.keys(fields);
     if (!columns.some(key => fields[key] !== fresh[key])) continue;
     appRun('UPDATE ' + (kind === 'post' ? 'posts' : 'pages') + ' SET ' + columns.map(key => key + '=?').join(',') + ' WHERE id=?', ...columns.map(key => fields[key]), fresh.id);
     migrated++;
    }
    appRun('DELETE FROM content_write_context');
   });
   await saveMigrationState(statePath, state);
  }
  console.log(JSON.stringify({ phase:'content', kind, migrated }));
 }

 let media = appAll("SELECT * FROM media WHERE cloudinary_url LIKE '%res.cloudinary.com%' OR original_url LIKE '%res.cloudinary.com%' ORDER BY id"), migratedMedia = 0;
 while (media.length) {
  const batch = media.splice(0, 50);
  await withSqliteWrite(appDb, () => {
   appRun("INSERT INTO media_write_context VALUES(1,'system','cloudinary-r2-migration')");
   for (const selected of batch) {
    const row = appOne('SELECT * FROM media WHERE id=?', selected.id);
    if (!row) continue;
    const source = isCloudinaryUrl(row.cloudinary_url) ? row.cloudinary_url : row.original_url;
    if (!isCloudinaryUrl(source)) continue;
    const found = resolve(source);
    if (!found?.asset || found.reason === 'different_version' && !/^arenaturka\/astro\/[a-f0-9]{64}$/.test(found.asset.publicId)) throw new Error('Unmatched Cloudinary media record ' + row.id);
    const url = urls.get(found.asset.id);
    if (!url) throw new Error('Cloudinary media asset was not copied ' + row.id);
    if (row.cloudinary_url !== url) { appRun('UPDATE media SET cloudinary_url=? WHERE id=?', url, row.id); migratedMedia++; }
   }
   appRun('DELETE FROM media_write_context');
  });
 }
 const remaining = appOne("SELECT (SELECT COUNT(*) FROM media WHERE cloudinary_url LIKE '%res.cloudinary.com%')+(SELECT COUNT(*) FROM posts WHERE cover LIKE '%res.cloudinary.com%' OR content LIKE '%res.cloudinary.com%' OR excerpt LIKE '%res.cloudinary.com%')+(SELECT COUNT(*) FROM pages WHERE content LIKE '%res.cloudinary.com%') AS n");
 if (Number(remaining.n) !== 0) throw new Error('Cloudinary references remain in current content');
 state.phase = 'complete'; state.assetCount = assets.length; state.migratedMedia = migratedMedia; state.finishedAt = new Date().toISOString();
 await unlink(statePath).catch(error => { if (error.code !== 'ENOENT') throw error; });
 await unlink(statePath + '.tmp').catch(error => { if (error.code !== 'ENOENT') throw error; });
 console.log(JSON.stringify({ phase:'complete', assets:assets.length, copied, skipped, unavailable, migratedMedia, remaining:Number(remaining.n), bytes:bytesTotal }));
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
 } else if (command === 'migrate' && input && args.length === 0) {
  await migrateAll(input);
 } else {
  throw new Error('Usage: inventory <sqlite-file> | pilot <inventory.json> <cover-asset-id> <gallery-asset-id> <body-asset-id> | migrate /data/arena.sqlite');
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
