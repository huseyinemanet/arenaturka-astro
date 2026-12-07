#!/usr/bin/env python3
"""Read-only GitHub evidence validation, shared by the runner and host gateway."""
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import re
import urllib.request

REPO = 'huseyinemanet/arenaturka-astro'
REPO_ID = 1483535376
WORKFLOW = '.github/workflows/release.yml'
MAX_AGE = timedelta(hours=6)
REQUIRED_STEPS = {
    'Verify': ('Install locked dependencies and verify icon license',
               'Full application tests, typecheck and production build'),
    'Recovery': ('Deployment and recovery tests',),
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(path, token):
    request = urllib.request.Request('https://api.github.com/repos/' + REPO + path,
        headers={'Authorization': 'Bearer ' + token,
                 'Accept': 'application/vnd.github+json',
                 'User-Agent': 'ArenaTurka-Verification'})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
        return json.load(response)


def positive_id(value):
    if type(value) is not int or value < 1:
        raise ValueError('Invalid GitHub identity')
    return value


def timestamp(value):
    result = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None:
        raise ValueError('Missing timestamp timezone')
    return result


def check_repository(run):
    for field in ('repository', 'head_repository'):
        if run.get(field, {}).get('id') != REPO_ID or run.get(field, {}).get('full_name') != REPO:
            raise ValueError('Unexpected source repository')


def job(jobs, name, run_id, sha):
    entries = jobs.get('jobs', [])
    if type(jobs.get('total_count')) is not int or jobs['total_count'] != len(entries) or len(entries) > 100:
        raise ValueError('Incomplete job response')
    found = [entry for entry in entries if entry.get('name') == name]
    if len(found) != 1 or found[0].get('run_id') != run_id or found[0].get('head_sha') != sha:
        raise ValueError('Missing, duplicate or mismatched job: ' + name)
    return found[0]


def full_checks(jobs, run_id, sha):
    checked = []
    for name, steps in REQUIRED_STEPS.items():
        entry = job(jobs, name, run_id, sha)
        if entry.get('status') != 'completed' or entry.get('conclusion') != 'success':
            raise ValueError('Required verification has not passed: ' + name)
        for name in steps:
            matches = [step for step in entry.get('steps', []) if step.get('name') == name]
            if len(matches) != 1 or matches[0].get('status') != 'completed' or matches[0].get('conclusion') != 'success':
                raise ValueError('Required test step did not succeed')
        checked.append(entry)
    return checked


def verify_source(run, jobs, sha, now=None):
    now = now or datetime.now(timezone.utc)
    check_repository(run)
    expected = {'head_sha': sha, 'head_branch': 'main', 'path': WORKFLOW,
                'event': 'push', 'status': 'completed', 'conclusion': 'success'}
    if any(run.get(key) != value for key, value in expected.items()):
        raise ValueError('Source is not a successful main push for this exact workflow and commit')
    positive_id(run.get('run_attempt'))
    for entry in full_checks(jobs, positive_id(run.get('id')), sha):
        age = now - timestamp(entry.get('completed_at', ''))
        if age < timedelta(0) or age > MAX_AGE:
            raise ValueError('Verification is expired or future-dated')


def find_evidence(sha, call, now=None, current_run_id=None):
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('A full commit is required')
    listing = '/actions/workflows/release.yml/runs?branch=main&head_sha=' + sha + '&per_page=100'
    def latest(source=None):
        response = call(listing)
        runs = response.get('workflow_runs', [])
        if not runs or response.get('total_count') != len(runs) or len(runs) > 100:
            raise ValueError('No complete push history available')
        if source is not None:
            for entry in runs:
                if entry.get('id') in (source['id'], current_run_id) or entry.get('event') not in ('push', 'workflow_dispatch'):
                    continue
                if timestamp(entry['updated_at']) >= timestamp(source['updated_at']) and (entry.get('status') != 'completed' or entry.get('conclusion') != 'success'):
                    raise ValueError('A newer unsuccessful or pending run invalidates reuse')
        # Only pushes can supply evidence; manual reuse can never form a chain.
        pushes = [entry for entry in runs if entry.get('event') == 'push']
        if not pushes:
            raise ValueError('No full push verification available')
        return positive_id(max(pushes, key=lambda r: (timestamp(r['created_at']), positive_id(r['id'])))['id'])
    run_id = latest()
    path = '/actions/runs/' + str(run_id)
    run = call(path)
    if run.get('id') != run_id:
        raise ValueError('Unexpected run response')
    attempt = positive_id(run.get('run_attempt'))
    jobs = call(path + '/attempts/' + str(attempt) + '/jobs?per_page=100')
    verify_source(run, jobs, sha, now)
    # A rerun/new push racing validation invalidates this evidence.
    confirmed = call(path)
    if confirmed.get('id') != run_id or confirmed.get('run_attempt') != attempt or latest(confirmed) != run_id:
        raise ValueError('Verification identity changed during lookup')
    verify_source(confirmed, jobs, sha, now)
    return confirmed, jobs


def resolve(environ, call, now=None):
    result = {'reuse': 'false', 'verification_run_id': str(positive_id(int(environ['GITHUB_RUN_ID']))),
              'verification_attempt': str(positive_id(int(environ['GITHUB_RUN_ATTEMPT'])))}
    if environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch' and environ.get('GITHUB_REF') == 'refs/heads/main' and environ.get('FORCE_VERIFY') != 'true':
        try:
            run, _ = find_evidence(environ['GITHUB_SHA'], call, now, int(environ['GITHUB_RUN_ID']))
            result.update(reuse='true', verification_run_id=str(run['id']), verification_attempt=str(run['run_attempt']))
        except Exception as error:
            # API denial, expiry or malformed data only causes full checks. Never
            # log an HTTP response body, credential or untrusted exception text.
            print('Reusable verification unavailable (' + type(error).__name__ + '); running full checks.')
    return result


if __name__ == '__main__':
    result = resolve(os.environ, lambda path: api(path, os.environ['GH_TOKEN']))
    with Path(os.environ['GITHUB_OUTPUT']).open('a') as output:
        for key, value in result.items():
            output.write(key + '=' + value + '\n')
    print(json.dumps(result))
    with Path(os.environ['GITHUB_STEP_SUMMARY']).open('a') as summary:
        if result['reuse'] == 'true':
            summary.write('Reusing full verification for this exact commit: https://github.com/' + REPO + '/actions/runs/' + result['verification_run_id'] + ' (attempt ' + result['verification_attempt'] + '). Host will independently revalidate it.\n')
        else:
            summary.write('Full Verify and Recovery checks are required in this run.\n')
