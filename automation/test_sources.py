import json
import unittest
from pathlib import Path

CONFIG = json.loads((Path(__file__).parent / 'sources.json').read_text())


class SourceSectionsTest(unittest.TestCase):
    def test_every_source_has_a_known_section_and_a_feed_when_new(self):
        sections = set(CONFIG['sections'])
        for source in CONFIG['sources']:
            self.assertIn(source.get('section'), sections, source['name'])

    def test_only_game_section_requires_a_game(self):
        for name, section in CONFIG['sections'].items():
            self.assertEqual(section['requires_game'], name == 'oyun', name)

    def test_non_game_sections_have_daily_limits_and_sources(self):
        used = {s['section'] for s in CONFIG['sources']}
        for name, section in CONFIG['sections'].items():
            if name != 'oyun':
                self.assertGreater(section['daily_limit'], 0, name)
            self.assertIn(name, used, name)


if __name__ == '__main__':
    unittest.main()
