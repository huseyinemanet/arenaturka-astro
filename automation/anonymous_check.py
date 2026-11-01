"""Read-only, cookie-free checks of ArenaTurka canonical article URLs."""
import argparse
import hashlib
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ORIGIN = 'https://arenaturka.com'
USER_AGENT = 'ArenaTurkaNewsroom/1.0 (+https://arenaturka.com/iletisim)'


def validate_url(url):
    parsed = urllib.parse.urlsplit(url)
    if (parsed.scheme != 'https' or parsed.netloc != 'arenaturka.com'
            or parsed.query or parsed.fragment):
        raise ValueError('Only canonical HTTPS ArenaTurka URLs without query/fragment are allowed')
    return url


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def classify(status, headers, body):
    if status == 403 and b'error code: 1010' in body:
        return 'edge_blocked'
    title = re.search(r'<title[^>]*>(.*?)</title>', body.decode('utf-8', errors='replace'), re.S | re.I)
    title = title.group(1).strip() if title else ''
    if (status == 404 and title == 'Sayfa bulunamadı'
            and 'text/html' in headers.get('content-type', '')
            and 'noindex' in headers.get('x-robots-tag', '')):
        return 'not_public'
    if status == 200 and 'text/html' in headers.get('content-type', ''):
        return 'public_response'
    return 'unverified'


def check(url):
    validate_url(url)
    # No cookie jar, browser cookies, credentials, proxy override or UA impersonation.
    opener = urllib.request.build_opener(SameOriginRedirect())
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT, 'Accept': 'text/html'})
    try:
        response = opener.open(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        body = response.read(4 * 1024 * 1024 + 1)
        if len(body) > 4 * 1024 * 1024:
            raise ValueError('Response exceeded verification size limit')
        headers = {k.lower(): v for k, v in response.headers.items()
                   if k.lower() in {'content-type', 'x-robots-tag', 'server', 'server-timing', 'cf-ray'}}
        return {'url': url, 'final_url': response.url, 'status': response.status,
                'classification': classify(response.status, headers, body),
                'checked_at': datetime.now(timezone.utc).isoformat(),
                'cookie_sent': False, 'user_agent': USER_AGENT, 'headers': headers,
                'response_sha256': hashlib.sha256(body).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    try:
        result = check(args.url)
    except (ValueError, OSError) as error:
        result = {'url': args.url, 'classification': 'unverified', 'error': str(error)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['classification'] in {'not_public', 'public_response'} else 1


if __name__ == '__main__':
    raise SystemExit(main())
