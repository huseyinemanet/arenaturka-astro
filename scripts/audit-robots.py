"""Cookie-free edge diagnostics. User-agent probes never prove bot identity."""
import argparse
import hashlib
import json
import urllib.error
import urllib.request

ORIGIN = 'https://arenaturka.com'
AUDIT_AGENT = 'ArenaTurkaTechnicalAudit/1.0 (+https://arenaturka.com/iletisim)'
PRIVATE = ('/is-birligi', '/admin', '/api/', '/tema-servis/')
TRAINING = ('GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended')


def rules(body):
    """Read groups, retaining repeated groups for RFC 9309 combination."""
    groups, agents, directives = [], [], []
    for line in body.splitlines():
        line = line.split('#', 1)[0].strip()
        if ':' not in line:
            continue
        key, value = (part.strip() for part in line.split(':', 1))
        key = key.lower()
        if key == 'user-agent':
            if directives:
                groups.append((agents, directives))
                agents, directives = [], []
            agents.append(value.lower())
        elif agents:
            directives.append((key, value))
    if agents:
        groups.append((agents, directives))
    return groups


def allowed(groups, agent, path):
    # Tokens used here have no wildcards in paths; do not claim a general REP parser.
    named = [(a, d) for a, d in groups if agent.lower() in a]
    selected = named or [(a, d) for a, d in groups if '*' in a]
    matching = [(len(value), key == 'allow') for _, d in selected
                for key, value in d if key in ('allow', 'disallow')
                and value and path.startswith(value)]
    return max(matching, default=(0, True))[1]


def analyze(body):
    groups = rules(body)
    return {
        'sha256': hashlib.sha256(body.encode()).hexdigest(),
        'bytes': len(body.encode()),
        'sitemap': 'Sitemap: ' + ORIGIN + '/sitemap.xml' in body,
        'privateDisallows': {path: not allowed(groups, AUDIT_AGENT, path) for path in PRIVATE},
        'trainingDisallows': {agent: not allowed(groups, agent, '/') for agent in TRAINING},
        'rootBlockedTokens': sorted({a for agents, directives in groups for a in agents
                                     if a != '*' and ('disallow', '/') in directives}),
        'contentSignals': sorted({v for _, d in groups for k, v in d if k == 'content-signal'}),
    }


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(path, agent):
    opener = urllib.request.build_opener(NoRedirect)
    try:
        response = opener.open(urllib.request.Request(ORIGIN + path,
                               headers={'User-Agent': agent}), timeout=15)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        raw = response.read(262145)
        if len(raw) > 262144:
            raise ValueError('Diagnostic response exceeds 256 KiB')
        body = raw.decode('utf-8', errors='replace')
        result = {'path': path, 'status': response.status,
                  'ray': response.headers.get('cf-ray'),
                  'cache': response.headers.get('cf-cache-status'),
                  'signatureDenied1010': response.status == 403 and '1010' in body}
        if path == '/robots.txt':
            result.update(analyze(body))
        else:
            result['sitemapIndex'] = '<sitemapindex' in body
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json', action='store_true', help='Machine-readable output (default)')
    parser.parse_args()
    matrix = {name: [fetch(path, agent) for path in ('/robots.txt', '/sitemap.xml')]
              for name, agent in [('identified-audit', AUDIT_AGENT),
                                  ('library-default-control', 'Python-urllib/3.14')]}
    public, sitemap = matrix['identified-audit']
    good = (public['status'] == 200 and public['sitemap']
            and all(public['privateDisallows'].values())
            and all(public['trainingDisallows'].values())
            and sitemap['status'] == 200 and sitemap['sitemapIndex'])
    print(json.dumps({'origin': ORIGIN, 'auditAgent': AUDIT_AGENT,
                     'publicPolicyComplete': good, 'matrix': matrix,
                     'note': 'Library-default control is diagnostic, not crawler identity. No WAF exceptions or policy changes are made.'}, ensure_ascii=False, indent=2))
    return 0 if good else 1


if __name__ == '__main__':
    raise SystemExit(main())
