import {parseDocument} from 'htmlparser2';
import {findAll, getOuterHTML, textContent, replaceElement} from 'domutils';
import {encode} from 'entities';
import {buttonVariants} from './control-variants';
import {icon} from './icons.mjs';
import hljs from 'highlight.js/lib/common';
import powershell from 'highlight.js/lib/languages/powershell';

hljs.registerLanguage('powershell', powershell);
const MAX_HIGHLIGHT_LENGTH = 20_000;

export function highlightArticleCode(text: string, hint = '') {
 const language = hint.toLowerCase();
 const plain = () => ({html: encode(text), language: 'plaintext', label: 'Metin'});
 if (['text', 'plain', 'plaintext', 'prompt', 'nohighlight'].includes(language) || text.length > MAX_HIGHLIGHT_LENGTH) return plain();
 if (language && hljs.getLanguage(language)) {
  return {html: hljs.highlight(text, {language, ignoreIllegals: true}).value, language, label: hljs.getLanguage(language)?.name || language};
 }
 // Long natural-language instructions must not become a falsely detected program.
 const lines = text.split(/\r?\n/).filter(line => line.trim());
 const proseLines = lines.filter(line => line.split(/\s+/).length > 14 && /[.!?]\s*$/.test(line));
 if (proseLines.length >= 2 && proseLines.length >= lines.length / 3) return plain();
 const ps = /^(?:\s*(?:PS [^>]+>\s*)?)(?:Get-FileHash\b|&\s*["'][A-Z]:\\)/im.test(text);
 const result = ps ? hljs.highlight(text, {language: 'powershell'}) : hljs.highlightAuto(text);
 if (!result.language || (!ps && result.relevance < 5)) return plain();
 return {html: result.value, language: result.language, label: hljs.getLanguage(result.language)?.name || result.language};
}

// Only decorate public rendering; stored CMS HTML and copied characters stay intact.
export function renderArticleCode(html: string): string {
 if (!/<pre[\s>]/i.test(html)) return html;
 const document = parseDocument(html);
 for (const pre of findAll(node => node.name === 'pre', document.children)) {
  if (pre.parent && 'attribs' in pre.parent && pre.parent.attribs.class?.split(/\s+/).includes('article-code-block')) continue;
  const code = findAll(node => node.name === 'code', pre.children)[0];
  const classes = `${pre.attribs.class || ''} ${code?.attribs.class || ''}`;
  const hint = classes.match(/(?:language|lang)-([\w+-]+)/i)?.[1] || (/\bnohighlight\b/.test(classes) ? 'plaintext' : '');
  const text = textContent(code || pre);
  const result = highlightArticleCode(text, hint);
  const prompt = result.language === 'plaintext' && text.length > 600;
  const label = prompt ? 'Prompt / metin' : result.label;
  const copyLabel = prompt ? 'Promptu kopyala' : 'Kopyala';
  const wrapper = parseDocument(`<div class="article-code-block" data-language="${encode(result.language)}"><div class="article-code-toolbar"><span class="article-code-language">${encode(label)}</span><button type="button" class="${buttonVariants({variant: 'outline', className: 'article-code-copy min-h-11'})}" data-slot="button" data-variant="outline" data-size="default" data-copy-label="${copyLabel}" aria-label="${prompt ? 'Promptun tamamını kopyala' : 'Kod bloğunun tamamını kopyala'}" hidden>${icon('clone', {size: 16})}<span data-copy-text>${copyLabel}</span></button><span class="article-code-status" role="status" aria-live="polite"></span></div><pre tabindex="0" aria-label="${encode(label)} bloğu"><code class="hljs language-${encode(result.language)}">${result.html}</code></pre></div>`).children[0];
  replaceElement(pre, wrapper);
 }
 return getOuterHTML(document, {encodeEntities: 'utf8'});
}
