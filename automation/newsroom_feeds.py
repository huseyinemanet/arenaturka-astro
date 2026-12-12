"""Bounded feed pagination. Follow only publisher-advertised HTTPS next links."""
from datetime import datetime
from urllib.parse import urljoin, urlsplit
import xml.etree.ElementTree as ET

def feed_pages(url, article_base, since, now, get, parse, max_pages=4, page_template=None):
    items, seen_items, visited = [], set(), set()
    oldest, undated, exhausted = None, 0, False
    while url and len(visited) < max_pages:
        if url in visited or urlsplit(url).scheme != 'https':
            break
        visited.add(url)
        body = get(url)
        stats = {}
        page = parse(body, article_base, since, now, stats)
        undated += stats.get('undated', 0)
        day = stats.get('oldest')
        if day is not None:
            oldest = day if oldest is None else min(oldest, day)
        for item in page:
            if item['url'] not in seen_items:
                seen_items.add(item['url'])
                items.append(item)
        if oldest is not None and oldest <= since:
            break
        root = ET.fromstring(body)
        following = None
        for link in root.iter('{http://www.w3.org/2005/Atom}link'):
            if link.get('rel') == 'next' and link.get('href'):
                candidate = urljoin(url, link.get('href'))
                if urlsplit(candidate).scheme == 'https' and urlsplit(candidate).netloc == urlsplit(url).netloc:
                    following = candidate
        if not following and page_template:
            candidate = page_template.format(page=len(visited)+1)
            if urlsplit(candidate).scheme == 'https' and urlsplit(candidate).netloc == urlsplit(url).netloc:
                following = candidate
        if not following:
            exhausted = True
        url = following
    return items, {'oldest': oldest, 'undated': undated, 'pages': len(visited),
                   'pagination_exhausted': exhausted, 'page_limit_reached': bool(url and len(visited) == max_pages)}
