import copy
from datetime import datetime, timezone, timedelta
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location('verification_tests', Path(__file__).with_name('github-verification.py'))
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.sha = 'a' * 40
        self.now = datetime(2026, 12, 7, 8, tzinfo=timezone.utc)
        repository = {'id': v.REPO_ID, 'full_name': v.REPO}
        self.run = {'id': 456, 'run_attempt': 1, 'head_sha': self.sha, 'head_branch': 'main',
                    'path': v.WORKFLOW, 'event': 'push', 'status': 'completed', 'conclusion': 'success',
                    'repository': repository, 'head_repository': repository,
                    'created_at': '2026-12-07T07:40:00Z', 'updated_at': '2026-12-07T07:51:00Z'}
        self.jobs = {'total_count': 2, 'jobs': [
            {'name': name, 'run_id': 456, 'head_sha': self.sha, 'status': 'completed',
             'conclusion': 'success', 'completed_at': '2026-12-07T07:50:00Z',
             'steps': [{'name': step, 'status': 'completed', 'conclusion': 'success'} for step in steps]}
            for name, steps in v.REQUIRED_STEPS.items()]}
        self.env = {'GITHUB_EVENT_NAME': 'workflow_dispatch', 'GITHUB_REF': 'refs/heads/main',
                    'GITHUB_SHA': self.sha, 'GITHUB_RUN_ID': '789', 'GITHUB_RUN_ATTEMPT': '1', 'FORCE_VERIFY': 'false'}

    def call(self, path):
        if path.startswith('/actions/workflows/'):
            return {'total_count': 1, 'workflow_runs': [copy.deepcopy(self.run)]}
        if path == '/actions/runs/456':
            return copy.deepcopy(self.run)
        if path == '/actions/runs/456/attempts/1/jobs?per_page=100':
            return copy.deepcopy(self.jobs)
        raise AssertionError('Unexpected path ' + path)

    def test_fresh_exact_push_is_reused_and_linked_to_its_attempt(self):
        self.assertEqual(v.resolve(self.env, self.call, self.now),
                         {'reuse': 'true', 'verification_run_id': '456', 'verification_attempt': '1'})

    def test_push_pr_other_branch_and_forced_run_always_execute_full_checks(self):
        for change in ({'GITHUB_EVENT_NAME': 'push'}, {'GITHUB_EVENT_NAME': 'pull_request'},
                       {'GITHUB_REF': 'refs/heads/other'}, {'FORCE_VERIFY': 'true'}):
            call = Mock(side_effect=AssertionError('Must not query old evidence'))
            result = v.resolve(dict(self.env, **change), call, self.now)
            self.assertEqual(result['reuse'], 'false')
            self.assertEqual(result['verification_run_id'], '789')
            call.assert_not_called()

    def test_wrong_commit_branch_workflow_event_repository_or_status_is_rejected(self):
        for key, value in [('head_sha', 'b' * 40), ('head_branch', 'other'), ('path', '.github/workflows/other.yml'),
                           ('event', 'pull_request'), ('event', 'workflow_dispatch'), ('status', 'in_progress'),
                           ('conclusion', 'failure'), ('run_attempt', True),
                           ('repository', {'id': 1, 'full_name': v.REPO}),
                           ('head_repository', {'id': v.REPO_ID, 'full_name': 'fork/repo'})]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                v.verify_source(dict(self.run, **{key: value}), self.jobs, self.sha, self.now)

    def test_missing_skipped_failed_duplicate_or_mismatched_jobs_are_rejected(self):
        for index in (0, 1):
            for change in ({'conclusion': 'skipped'}, {'conclusion': 'failure'}, {'status': 'in_progress'},
                           {'run_id': 999}, {'head_sha': 'b' * 40}):
                jobs = copy.deepcopy(self.jobs)
                jobs['jobs'][index].update(change)
                with self.subTest(index=index, change=change), self.assertRaises(ValueError):
                    v.verify_source(self.run, jobs, self.sha, self.now)
            for entries in (self.jobs['jobs'][:index] + self.jobs['jobs'][index + 1:],
                            self.jobs['jobs'] + [self.jobs['jobs'][index]]):
                with self.assertRaises(ValueError):
                    v.verify_source(self.run, {'total_count': len(entries), 'jobs': entries}, self.sha, self.now)

    def test_successful_job_without_actual_successful_test_steps_is_rejected(self):
        for index in (0, 1):
            for kind in ('missing', 'duplicate', 'skipped', 'failure', 'in_progress'):
                jobs = copy.deepcopy(self.jobs)
                steps = jobs['jobs'][index]['steps']
                if kind == 'missing': steps.pop()
                elif kind == 'duplicate': steps.append(copy.deepcopy(steps[0]))
                elif kind == 'in_progress': steps[0]['status'] = kind
                else: steps[0]['conclusion'] = kind
                with self.subTest(index=index, kind=kind), self.assertRaises(ValueError):
                    v.verify_source(self.run, jobs, self.sha, self.now)

    def test_expiry_future_and_malformed_timestamps_fail_closed(self):
        for completed in ((self.now - v.MAX_AGE - timedelta(seconds=1)).isoformat(),
                          (self.now + timedelta(seconds=1)).isoformat(), '', '2026-12-07T07:50:00'):
            jobs = copy.deepcopy(self.jobs)
            jobs['jobs'][0]['completed_at'] = completed
            with self.subTest(completed=completed), self.assertRaises(ValueError):
                v.verify_source(self.run, jobs, self.sha, self.now)

    def test_api_errors_and_incomplete_history_fall_back_to_full_checks(self):
        for call in (Mock(side_effect=OSError('private error must not be printed')),
                     Mock(return_value={'total_count': 0, 'workflow_runs': []}),
                     Mock(return_value={'total_count': 101, 'workflow_runs': [self.run]})):
            result = v.resolve(self.env, call, self.now)
            self.assertEqual(result['reuse'], 'false')

    def test_newer_failed_push_blocks_older_success(self):
        newer = dict(self.run, id=457, created_at='2026-12-07T07:45:00Z', conclusion='failure')
        calls = []
        def call(path):
            calls.append(path)
            if path.startswith('/actions/workflows/'):
                return {'total_count': 2, 'workflow_runs': [self.run, newer]}
            if path == '/actions/runs/457': return newer
            if '/457/attempts/' in path: return self.jobs
            raise AssertionError('Older success must not be consulted')
        self.assertEqual(v.resolve(self.env, call, self.now)['reuse'], 'false')
        self.assertNotIn('/actions/runs/456', calls)

    def test_rerun_or_new_push_during_lookup_invalidates_evidence(self):
        count = 0
        def rerun(path):
            nonlocal count
            if path == '/actions/runs/456':
                count += 1
                if count == 2: return dict(self.run, run_attempt=2, status='in_progress')
            return self.call(path)
        self.assertEqual(v.resolve(self.env, rerun, self.now)['reuse'], 'false')
        count = 0
        def new_push(path):
            nonlocal count
            if path.startswith('/actions/workflows/'):
                count += 1
                if count == 2:
                    return {'total_count': 1, 'workflow_runs': [dict(self.run, id=457)]}
            return self.call(path)
        self.assertEqual(v.resolve(self.env, new_push, self.now)['reuse'], 'false')

    def test_newer_failed_or_pending_manual_checks_block_reuse_but_current_run_does_not(self):
        for status, conclusion in [('completed', 'failure'), ('completed', 'cancelled'), ('in_progress', None)]:
            other = dict(self.run, id=800, event='workflow_dispatch', status=status, conclusion=conclusion,
                         updated_at='2026-12-07T07:55:00Z')
            def call(path):
                if path.startswith('/actions/workflows/'):
                    return {'total_count': 2, 'workflow_runs': [self.run, other]}
                return self.call(path)
            with self.subTest(status=status, conclusion=conclusion):
                self.assertEqual(v.resolve(self.env, call, self.now)['reuse'], 'false')
                other['id'] = 789
                self.assertEqual(v.resolve(self.env, call, self.now)['reuse'], 'true')


if __name__ == '__main__':
    unittest.main()
