import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('robots_audit', pathlib.Path(__file__).with_name('audit-robots.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class RobotsAuditTests(unittest.TestCase):
    def test_managed_and_origin_wildcard_groups_combine_without_losing_named_blocks(self):
        body = ('User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n'
                'User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n'
                'User-agent: *\nDisallow: /admin\nDisallow: /api/\n'
                'Sitemap: https://arenaturka.com/sitemap.xml\n')
        groups = audit.rules(body)
        self.assertFalse(audit.allowed(groups, audit.AUDIT_AGENT, '/admin'))
        self.assertTrue(audit.allowed(groups, audit.AUDIT_AGENT, '/haberler'))
        self.assertFalse(audit.allowed(groups, 'GPTBot', '/'))
        self.assertFalse(audit.allowed(groups, 'ClaudeBot', '/haberler'))
        self.assertTrue(audit.analyze(body)['sitemap'])

    def test_managed_only_fallback_is_not_misreported_as_complete(self):
        body = 'User-agent: *\nAllow: /\nUser-agent: GPTBot\nDisallow: /\n'
        result = audit.analyze(body)
        self.assertFalse(result['sitemap'])
        self.assertFalse(result['privateDisallows']['/admin'])
        self.assertTrue(result['trainingDisallows']['GPTBot'])

    def test_named_group_takes_precedence_and_allow_wins_equal_length(self):
        groups = audit.rules('User-agent: *\nDisallow: /\nUser-agent: audit\nDisallow: /x\nAllow: /x\n')
        self.assertTrue(audit.allowed(groups, 'audit', '/x'))
        self.assertFalse(audit.allowed(groups, 'other', '/x'))


if __name__ == '__main__':
    unittest.main()
