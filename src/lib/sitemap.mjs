import {publishedPages} from './pages.mjs';
import { all } from './db.mjs';
import { SITE } from './core.mjs';
import { categoryPath, tagPath, authorPath, INFO_SLUGS } from './urls.mjs';

const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const sections = ['static', 'boards', 'topics', 'tags'];
const xml = value => String(value).replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[char]));
const location = path => xml(new URL(path, SITE).href);
const response = body => new Response('<?xml version="1.0" encoding="UTF-8"?>\n' + body, {
  headers: { 'Content-Type': 'application/xml; charset=utf-8' },
});

export function sitemapIndex() {
  return response(`<sitemapindex xmlns="${namespace}">\n` + sections.map(section =>
    `  <sitemap><loc>${location('/sitemap-' + section + '.xml')}</loc></sitemap>`
  ).join('\n') + '\n</sitemapindex>');
}

export function sitemapSection(section) {
  let entries;
  switch (section) {
    case 'static':
      entries = ['/', '/haberler', '/oyunlar', '/hileler', '/incelemeler', '/konu-etiketleri',
        ...publishedPages().map(page => '/' + page.slug),
        ...['pc', 'playstation', 'xbox', 'nintendo', 'mobil'].map(slug => '/platform/' + slug)
      ].map(path => ({ path })).concat(all("SELECT login FROM members m WHERE EXISTS(SELECT 1 FROM posts p WHERE p.author_id=m.id AND p.status='published') ORDER BY m.id").map(author=>({path:authorPath(author)})));
      break;
    case 'boards':
      entries = all('SELECT name FROM categories ORDER BY id').map(category => ({ path: categoryPath(category) }));
      break;
    case 'topics':
      entries = all("SELECT slug,updated_at FROM posts WHERE status='published' ORDER BY id")
        .map(post => ({ path: '/' + post.slug, updated: post.updated_at }));
      break;
    case 'tags':
      entries = all("SELECT normalized FROM tags WHERE EXISTS(SELECT 1 FROM post_tags pt JOIN posts p ON p.id=pt.post_id WHERE pt.tag_id=tags.id AND p.status='published') ORDER BY id")
        .map(tag => ({ path: tagPath(tag) }));
      break;
    default:
      return new Response('Bulunamadı', { status: 404 });
  }
  return response(`<urlset xmlns="${namespace}">\n` + entries.map(entry =>
    `  <url><loc>${location(entry.path)}</loc>` +
    (entry.updated ? `<lastmod>${new Date(entry.updated * 1000).toISOString()}</lastmod>` : '') + '</url>'
  ).join('\n') + '\n</urlset>');
}
