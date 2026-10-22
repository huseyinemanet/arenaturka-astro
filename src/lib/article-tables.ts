import {parseDocument} from 'htmlparser2';
import {appendChild, findAll, getOuterHTML, replaceElement} from 'domutils';

// Presentation belongs to the rendered article, never the saved editor content.
export function renderArticleTables(html: string): string {
 if (!/<table[\s>]/i.test(html)) return html;
 const document = parseDocument(html);
 for (const table of findAll(node => node.name === 'table', document.children)) {
  if (table.parent && 'attribs' in table.parent && table.parent.attribs.class?.split(/\s+/).includes('article-table-scroll')) continue;
  const wrapper = parseDocument('<div class="article-table-scroll" role="region" aria-label="Haber tablosu" tabindex="0"></div>').children[0];
  if (!('children' in wrapper)) throw new Error('Invalid table wrapper');
  replaceElement(table, wrapper);
  appendChild(wrapper, table);
 }
 return getOuterHTML(document, {encodeEntities: 'utf8'});
}
