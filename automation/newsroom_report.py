"""Idempotent daily GitHub delivery, retaining all text outside our marked section."""
import hashlib
import json
import subprocess
import urllib.parse
from datetime import datetime
from zoneinfo import ZoneInfo
from newsroom_commands import write_private

REPO = 'huseyinemanet/arenaturka'


def gh(*args, payload=None):
    cmd = ['gh', 'api', *args]
    if payload is not None:
        cmd += ['--input', '-']
    result = subprocess.run(cmd, input=json.dumps(payload) if payload is not None else None,
                            text=True, capture_output=True, timeout=40)
    if result.returncode:
        raise ValueError('GitHub API failed; delivery remains pending (no automatic create retry).')
    return json.loads(result.stdout) if result.stdout.strip() else None


def merge_section(body, date, summary):
    start, end = f'<!-- newsroom:{date}:start -->', f'<!-- newsroom:{date}:end -->'
    if body.count(start) != body.count(end) or body.count(start) > 1:
        raise ValueError('Ambiguous report section; reconcile manually')
    section = start+'\n## Oyun merkezi haberleri\n\n'+summary.strip()+'\n'+end
    if start in body:
        a, b = body.index(start), body.index(end)+len(end)
        if b < a:
            raise ValueError('Malformed report markers')
        return body[:a]+section+body[b:]
    return body.rstrip()+'\n\n'+section+'\n'


def report(room, token, summary_path, apply=False, api=gh):
    if summary_path is None:
        raise ValueError('--summary requires a reviewed public-safe Markdown summary')
    if not summary_path.resolve().is_relative_to(room.root.resolve()):
        raise ValueError('Summary must be a private .editorial file')
    summary = summary_path.read_text()
    if '<!-- newsroom:' in summary:
        raise ValueError('Summary must not contain report control markers')
    today = datetime.now(ZoneInfo('Europe/Istanbul')).replace(hour=0, minute=0, second=0, microsecond=0)
    date = today.date().isoformat()
    # Today's issue is created or edited today, so older issues need not be listed.
    since = urllib.parse.quote(today.isoformat())
    marker = f'<!-- arenaturka-editorial-report:{date} -->'
    title = f'Günlük yayın raporu: {date}'
    receipt_path = room.root/'reports'/(date+'.json')
    old = json.loads(receipt_path.read_text()) if receipt_path.exists() else {}
    matches = []
    page = 1
    while True:
        issues = api(f'repos/{REPO}/issues?state=all&since={since}&per_page=100&page={page}')
        for issue in issues:
            if 'pull_request' not in issue and (issue['title'] == title or marker in (issue.get('body') or '')):
                matches.append(issue)
        if len(issues) < 100:
            break
        page += 1
    if len(matches) > 1:
        raise ValueError('Multiple daily issues found; never create another')
    issue = matches[0] if matches else None
    if not issue and old:
        raise ValueError('Existing delivery/intent receipt requires reconciliation; no new issue created')
    body = issue.get('body') or '' if issue else marker
    proposed = merge_section(body, date, summary)
    digest = hashlib.sha256(proposed.encode()).hexdigest()
    result = {'ok': True, 'status': 'prepared', 'date': date, 'issue': issue['number'] if issue else None,
              'body_sha256': digest, 'body': proposed}
    if not apply:
        return result
    if issue and proposed == body:
        write_private(receipt_path, {**old, 'date': date, 'status': 'delivered',
                                    'issue': issue['number'], 'url': issue['html_url'], 'body_sha256': digest,
                                    'metadata_status': old.get('metadata_status', 'needs_project_milestone_parent_verification')})
        return {'ok': True, 'status': 'unchanged', 'url': issue['html_url']}

    room.run('renew', token)
    # Re-fetch immediately before edit. GitHub does not provide atomic compare-and-swap
    # for issue body PATCH; this detects earlier edits, not a simultaneous later edit.
    if issue:
        fresh = api(f'repos/{REPO}/issues/{issue["number"]}')
        if fresh.get('body') != issue.get('body'):
            raise ValueError('Issue changed during preparation; rebuild from the fresh body')
    intent = {'date': date, 'status': 'delivery_intent', 'issue': result['issue'], 'body_sha256': digest}
    write_private(receipt_path, intent)
    if issue:
        delivered = api(f'repos/{REPO}/issues/{issue["number"]}', '-X', 'PATCH', payload={'body': proposed})
    else:
        delivered = api(f'repos/{REPO}/issues', '-X', 'POST', payload={
            'title': title, 'body': proposed, 'assignees': ['huseyinemanet'],
            'labels': ['daily-report', 'automation', 'editorial']})
    verified = api(f'repos/{REPO}/issues/{delivered["number"]}')
    if verified.get('body') != proposed:
        raise ValueError('Report verification failed; reconcile existing issue before retry')
    receipt = {**intent, 'status': 'delivered', 'issue': verified['number'], 'url': verified['html_url'],
               'metadata_status': 'needs_project_milestone_parent_verification'}
    write_private(receipt_path, receipt)
    return {'ok': True, **receipt}
