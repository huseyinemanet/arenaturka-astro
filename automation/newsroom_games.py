"""Catalog game helpers for the newsroom: find, add from IGDB, store the Turkish profile text.

Uses only the newsroom-token routes /api/post-game-search, /api/game-import and
/api/newsroom/game-profile. Nothing here edits a post or any other profile field.
"""
import json
import time
import urllib.error
import urllib.parse
import urllib.request

from newsroom_draft import SITE, UA, NoRedirect, credential_header, CmsClient

PROFILE_ENDPOINT = '/api/newsroom/game-profile'
POLL_SECONDS, POLL_LIMIT = 3, 20


def _form(client, method, path, fields=None, headers=None):
    data = urllib.parse.urlencode(fields).encode() if fields is not None else None
    head = {'User-Agent': UA, 'Accept': 'application/json', **credential_header(client.cookie), **(headers or {})}
    if data is not None:
        head.update({'Origin': client.base, 'Content-Type': 'application/x-www-form-urlencoded'})
    req = urllib.request.Request(client.base + path, data=data, headers=head, method=method)
    try:
        response = client.opener.open(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        raw = response.read(1024 * 1024)
        kind = response.headers.get('Content-Type', '')
        return response.status, (json.loads(raw) if 'application/json' in kind else None)


def _csrf(client):
    status, body = client.get()
    if status == 401:
        raise ValueError('cms_session_required: renew the CMS session/elevation at /admin/dogrula')
    if status != 200 or not isinstance(body, dict) or not body.get('csrf'):
        raise ValueError('CMS endpoint unavailable (HTTP %s)' % status)
    return body['csrf']


def find_game(client, name):
    """Catalog lookup only; returns candidate games already in the database."""
    status, body = _form(client, 'GET', '/api/post-game-search?' + urllib.parse.urlencode({'q': name}))
    if status != 200 or not isinstance(body, dict):
        raise ValueError('Game search unavailable (HTTP %s)' % status)
    return body.get('games', [])


def search_igdb(client, csrf, name, sleep=time.sleep):
    status, body = _form(client, 'POST', '/api/game-import', {'operation': 'search', 'query': name}, {'x-csrf-token': csrf})
    if status not in (200, 202) or not isinstance(body, dict):
        raise ValueError('Game import search failed (HTTP %s): %s' % (status, (body or {}).get('error')))
    if body.get('status') == 'ready':
        return None, body.get('results', []), bool(body.get('catalogOnly'))
    search_id = body.get('id')
    for _ in range(POLL_LIMIT):
        sleep(POLL_SECONDS)
        status, body = _form(client, 'GET', '/api/game-import?' + urllib.parse.urlencode({'id': search_id}))
        if status == 200 and isinstance(body, dict) and body.get('status') == 'ready':
            return search_id, body.get('results', []), False
        if status == 200 and isinstance(body, dict) and body.get('status') == 'error':
            break
    raise ValueError('IGDB search did not finish; retry once, otherwise report human_action.')


def add_game(room, token, name, igdb_id, client, sleep=time.sleep):
    """Search IGDB, optionally import the chosen result, return the game id plus source text."""
    room.run('renew', token)
    csrf = _csrf(client)
    search_id, results, catalog_only = search_igdb(client, csrf, name, sleep)
    room.run('renew', token)
    if igdb_id is None:
        return {'ok': True, 'imported': False, 'candidates': results, 'catalog_only': catalog_only,
                'next': 'Pick the exact game and rerun with --igdb-id ID (results carry the IGDB id as "id").'}
    if catalog_only or not search_id:
        return {'ok': False, 'code': 'provider_unavailable',
                'next': 'IGDB is unavailable; do not guess. Record human_action and skip this story.'}
    if igdb_id not in [row.get('id') for row in results]:
        raise ValueError('igdb-id is not among the search results.')
    status, body = _form(client, 'POST', '/api/game-import', {'operation': 'import', 'id': search_id, 'game': str(igdb_id)}, {'x-csrf-token': csrf})
    if status != 200 or not isinstance(body, dict) or not body.get('location'):
        raise ValueError('Game import failed (HTTP %s): %s' % (status, (body or {}).get('error')))
    game_id = int(body['location'].rsplit('=', 1)[1])
    return {'ok': True, 'imported': True, 'game_id': game_id, **game_profile(room, token, game_id, client)}


def game_profile(room, token, game_id, client):
    room.run('renew', token)
    status, body = client.call('GET', '?game_id=%d' % game_id, endpoint=PROFILE_ENDPOINT)
    if status != 200 or not isinstance(body, dict) or not body.get('ok'):
        raise ValueError('Game profile unavailable (HTTP %s)' % status)
    return {'game': body['game']}


def save_turkish_profile(room, token, game_id, summary, storyline, client):
    """Store the Turkish text with the revision captured by a fresh read, never a refreshed one."""
    room.run('renew', token)
    status, body = client.call('GET', '?game_id=%d' % game_id, endpoint=PROFILE_ENDPOINT)
    if status != 200 or not isinstance(body, dict) or not body.get('ok'):
        raise ValueError('Game profile unavailable (HTTP %s)' % status)
    payload = {'csrf': body['csrf'], 'game_id': game_id, 'profile_revision': body['game']['profile']['revision']}
    if summary:
        payload['summary'] = summary
    if storyline:
        payload['storyline'] = storyline
    status, result = client.call('POST', payload=payload, endpoint=PROFILE_ENDPOINT)
    room.run('renew', token)
    if status == 200 and isinstance(result, dict) and result.get('ok'):
        return {'ok': True, 'game_id': game_id}
    return {'ok': False, 'http_status': status, 'code': (result or {}).get('code'), 'message': (result or {}).get('message'),
            'next': 'On conflict re-read the profile and decide; never overwrite blindly. Otherwise record human_action.'}
