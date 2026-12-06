import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'arena-sitemap-'));
process.env.DATA_DIR = dir;
const { db, run } = await import('../src/lib/db.mjs');
const { sitemapIndex, sitemapSection } = await import('../src/lib/sitemap.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");
run("INSERT INTO categories VALUES(1,'Test & Oyun','','test')");
for (const [id, status] of [[1, 'published'], [2, 'draft'], [3, 'archived']]) {
  run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,1,1,?,1,2)', id, 'Test', 'post-' + id, '', status);
  run('INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,?,1,1)', id, 'Tag ' + id, 'tag-' + id, 'T');
  run('INSERT INTO post_tags VALUES(?,?)', id, id);
}

test('Index links to separate XML maps and only published content and tags are included', async () => {
  const index = await sitemapIndex().text();
  assert(index.includes('<sitemapindex '));
  assert.equal((index.match(/<sitemap>/g) || []).length, 4);
  for (const section of ['static', 'boards', 'topics', 'tags']) {
    assert(index.includes('/sitemap-' + section + '.xml'));
    const response = sitemapSection(section);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /application\/xml/);
  }
  const staticMap=await sitemapSection('static').text();
  for(const key of ['teknoloji','otomobil','eglence'])assert(staticMap.includes('/bolum/'+key+'</loc>'));
  const topics = await sitemapSection('topics').text();
  assert(topics.includes('/post-1</loc><lastmod>1970-01-01T00:00:02.000Z</lastmod>'));
  assert(!topics.includes('/post-2'));
  assert(!topics.includes('/post-3'));
  const tags = await sitemapSection('tags').text();
  assert(tags.includes('/konu-etiketleri/tag-1'));
  assert(!tags.includes('tag-2'));
  assert(!tags.includes('tag-3'));
  assert.equal(sitemapSection('unknown').status, 404);
});

test.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
