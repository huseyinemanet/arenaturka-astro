"""Read Xbox's public dated feed pages, not its stale HTML archive or private API."""
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
import re
from urllib.parse import urlsplit, urljoin, urlencode
import xml.etree.ElementTree as ET


class Homepage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.feeds, self.articles = [], set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        href = attrs.get('href', '')
        if tag == 'link' and attrs.get('type') == 'application/rss+xml':
            self.feeds.append(href)
        if tag == 'a' and re.fullmatch(
                r'https://news\.xbox\.com/en-us/\d{4}/\d{2}/\d{2}/[^/?#]+/', href):
            self.articles.add(href)


def entries(body, origin):
    if b'<!DOCTYPE' in body.upper() or b'<!ENTITY' in body.upper():
        raise ValueError('Feed entity declarations are not accepted')
    root = ET.fromstring(body)
    items = []
    for node in root.findall('./channel/item'):
        url, title = node.findtext('link', '').strip(), node.findtext('title', '').strip()
        date = parsedate_to_datetime(node.findtext('pubDate', ''))
        parsed = urlsplit(url)
        if (not title or date.tzinfo is None or parsed.scheme != 'https'
                or not parsed.netloc or parsed.username or parsed.password):
            raise ValueError('Invalid dated listing entry')
        # Xbox occasionally syndicates a Rockstar link. Preserve it in the dated
        # list evidence, but do not fetch it or automatically queue another origin.
        items.append({'url': url, 'title': title[:300], 'published_at': date.isoformat(),
                      'external_link': parsed.netloc != origin})
    if not items:
        raise ValueError('Empty dated listing; cannot prove coverage')
    dates = [datetime.fromisoformat(x['published_at']) for x in items]
    if dates != sorted(dates, reverse=True):
        raise ValueError('Listing is not chronological')
    return items


def xbox_listing(url, since, now, get, max_pages=8):
    """Bounded snapshot with overlap, duplicate/order and homepage consistency checks.

    No content claims are verified here. Even complete listing entries require full
    article reading and CMS duplicate checks before editorial use.
    """
    if url != 'https://news.xbox.com/':
        raise ValueError('Xbox listing requires its reviewed public homepage')
    home = Homepage()
    home.feed(get(url).decode('utf-8', errors='strict'))
    feed = 'https://news.xbox.com/en-us/feed/'
    if feed not in [urljoin(url, x) for x in home.feeds] or not home.articles:
        raise ValueError('Homepage feed/article discovery changed; review required')
    all_items, pages, seen, first = [], [], set(), None
    covered = False
    # Homepage links expose calendar dates, not times. Read the entire boundary
    # day so an older card from that day cannot look like a missing feed entry.
    boundary = since.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    for page in range(1, max_pages + 1):
        target = feed if page == 1 else feed + '?' + urlencode({'paged': page})
        current = entries(get(target), 'news.xbox.com')
        if first is None:
            first = current
        if any(x['url'] in seen for x in current) or len({x['url'] for x in current}) != len(current):
            raise ValueError('Repeated entries/page; pagination not trustworthy')
        if all_items and datetime.fromisoformat(current[0]['published_at']) > datetime.fromisoformat(all_items[-1]['published_at']):
            raise ValueError('Page boundary is not chronological')
        if any(datetime.fromisoformat(x['published_at']) > now for x in current):
            raise ValueError('Future dated listing entry requires review')
        seen.update(x['url'] for x in current)
        all_items.extend(current)
        pages.append({'url': target, 'entries': current})
        if datetime.fromisoformat(current[-1]['published_at']) <= boundary:
            covered = True
            break
    # Page shifts can skip entries. A changed first page invalidates this snapshot.
    if entries(get(feed), 'news.xbox.com') != first:
        raise ValueError('Feed changed during pagination; retry next run')
    for article in home.articles:
        day = datetime.strptime('/'.join(urlsplit(article).path.split('/')[2:5]), '%Y/%m/%d').replace(tzinfo=timezone.utc)
        if covered and day.date() >= since.astimezone(timezone.utc).date() and article not in seen:
            raise ValueError('Homepage article missing from dated feed window')
    return {'items': [x for x in all_items if not x['external_link']
                     and since <= datetime.fromisoformat(x['published_at']) <= now],
            'pages': pages, 'window_start': since.isoformat(), 'window_covered': covered,
            'covered_through': now.isoformat() if covered else None,
            'method': 'public_paginated_dated_listing',
            'reason': 'Dated pages crossed overlap boundary; homepage and first page checked' if covered
                      else 'Page budget exhausted before overlap boundary; watermark unchanged'}
