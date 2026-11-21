import unittest
from unittest.mock import Mock, patch

import newsroom_games as games


class FakeRoom:
    def run(self, *args, **kwargs):
        return {}


class FakeClient:
    cookie, base, opener = 'arn_' + 'a' * 64, 'https://x.test', None

    def __init__(self, profile_revision='r1'):
        self.revision, self.posted = profile_revision, None

    def get(self, **query):
        return 200, {'csrf': 'c'}

    def call(self, method, query='', payload=None, endpoint=''):
        if method == 'GET':
            return 200, {'ok': True, 'csrf': 'c', 'game': {'id': 7, 'name': 'G', 'source': {'summary': 'S', 'storyline': 'T'},
                                                              'profile': {'revision': self.revision}}}
        self.posted = payload
        return 200, {'ok': True}


class GameTests(unittest.TestCase):
    def forms(self, answers):
        calls = []

        def fake(client, method, path, fields=None, headers=None):
            calls.append((method, path, fields))
            return answers.pop(0)
        return calls, fake

    def test_search_without_igdb_id_lists_candidates_and_imports_nothing(self):
        calls, fake = self.forms([(202, {'id': 'sid'}), (200, {'status': 'ready', 'results': [{'id': 5, 'name': 'Game'}]})])
        with patch.object(games, '_form', fake):
            result = games.add_game(FakeRoom(), 't', 'Game', None, FakeClient(), sleep=lambda s: None)
        self.assertEqual((result['imported'], result['candidates'][0]['id']), (False, 5))
        self.assertFalse(any(c[2] and c[2].get('operation') == 'import' for c in calls))

    def test_import_returns_game_id_and_source_text(self):
        calls, fake = self.forms([(202, {'id': 'sid'}), (200, {'status': 'ready', 'results': [{'id': 5}]}),
                                  (200, {'location': '/admin/oyunlar?oyun=7'})])
        with patch.object(games, '_form', fake):
            result = games.add_game(FakeRoom(), 't', 'Game', 5, FakeClient(), sleep=lambda s: None)
        self.assertEqual((result['game_id'], result['game']['source']['summary']), (7, 'S'))

    def test_igdb_id_must_come_from_results_and_catalog_only_never_imports(self):
        _, fake = self.forms([(202, {'id': 's'}), (200, {'status': 'ready', 'results': [{'id': 5}]})])
        with patch.object(games, '_form', fake), self.assertRaises(ValueError):
            games.add_game(FakeRoom(), 't', 'Game', 99, FakeClient(), sleep=lambda s: None)
        _, fake = self.forms([(200, {'status': 'ready', 'results': [], 'catalogOnly': True})])
        with patch.object(games, '_form', fake):
            result = games.add_game(FakeRoom(), 't', 'Game', 5, FakeClient(), sleep=lambda s: None)
        self.assertEqual(result['code'], 'provider_unavailable')

    def test_profile_uses_fresh_captured_revision(self):
        client = FakeClient('rev9')
        result = games.save_turkish_profile(FakeRoom(), 't', 7, 'Açıklama', '', client)
        self.assertTrue(result['ok'])
        self.assertEqual((client.posted['profile_revision'], client.posted['summary']), ('rev9', 'Açıklama'))
        self.assertNotIn('storyline', client.posted)


if __name__ == '__main__':
    unittest.main()
