import unittest
from anonymous_check import classify, validate_url


class AnonymousCheckTests(unittest.TestCase):
    def test_cloudflare_block_is_never_unpublished(self):
        self.assertEqual(classify(403, {}, b'error code: 1010\n'), 'edge_blocked')

    def test_bare_404_is_insufficient(self):
        self.assertEqual(classify(404, {}, b'Not Found'), 'unverified')

    def test_actual_application_404(self):
        self.assertEqual(classify(404, {'content-type': 'text/html; charset=utf-8',
                                      'x-robots-tag': 'noindex,nofollow,noarchive'},
                                  '<title>Sayfa bulunamadı</title>'.encode()), 'not_public')

    def test_public_article_does_not_pass_as_draft(self):
        self.assertEqual(classify(200, {'content-type': 'text/html'}, b'<title>News</title>'), 'public_response')

    def test_reject_preview_credentials_and_external_redirect_targets(self):
        for url in ['https://arenaturka.com/a?preview=1', 'https://user:password@arenaturka.com/a',
                    'http://arenaturka.com/a', 'https://elsewhere.example/a']:
            with self.assertRaises(ValueError):
                validate_url(url)


if __name__ == '__main__':
    unittest.main()
