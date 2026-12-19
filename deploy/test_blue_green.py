from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import blue_green as bg
import release


class HandoffTests(unittest.TestCase):
    def test_slot_selection_and_reject_unknown_route(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(bg, 'ACTIVE', Path(tmp)/'active'):
            self.assertEqual(bg.active_slot(), 'web')
            for slot in ('green','web'):
                bg.put(bg.ACTIVE, bg.upstream(slot))
                self.assertEqual(bg.active_slot(), slot)
            bg.put(bg.ACTIVE, 'unrelated')
            with self.assertRaises(RuntimeError):
                bg.active_slot()

    def test_failed_post_switch_smoke_reverts_before_cleanup(self):
        actions = []
        def reload(changes, slot):
            self.assertEqual(changes[bg.ACTIVE], bg.upstream(slot))
            actions.append(slot)
        def verify():
            actions.append('check')
            raise RuntimeError('smoke')
        with patch.object(bg, 'reload_files', side_effect=reload):
            with self.assertRaisesRegex(RuntimeError,'smoke'):
                bg.cutover('web','green',verify,lambda: actions.append('restored'))
        self.assertEqual(actions, ['green','check','web','restored'])

    def test_reload_failure_keeps_serving_slot_until_rollback_is_confirmed(self):
        with patch.object(bg, 'reload_files', side_effect=[RuntimeError('reload'),RuntimeError('rollback')]):
            with self.assertRaisesRegex(RuntimeError, 'rollback'):
                bg.cutover('green','web',self.fail,self.fail)

    def test_failed_nginx_validation_restores_exact_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'active'
            path.write_text('previous')
            with patch.object(bg,'workers',return_value={1}), patch.object(bg.subprocess,'run',side_effect=RuntimeError('invalid')) as run:
                with self.assertRaisesRegex(RuntimeError,'invalid'):
                    bg.reload_files({path:'bad'}, 'green')
                run.assert_called_once_with(['nginx','-t'],check=True)
            self.assertEqual(path.read_text(),'previous')

    def test_drain_waits_for_old_workers_and_exact_target(self):
        with patch.object(bg,'workers',side_effect=[{1,2},{2},{2}]), patch.object(bg,'probe',side_effect=['127.0.0.1:14321','127.0.0.1:14322']), patch.object(bg.time,'sleep') as sleep:
            bg.drain('green',{1})
            self.assertEqual(sleep.call_count,2)

    def test_status_field_only_and_never_payload(self):
        self.assertEqual(bg.access_counts([b'ip - - [date] "GET /502 HTTP/1.0" 200 502',
                                           b'ip - - [date] "GET / HTTP/1.1" 502 10']), (2,1))

    def test_overlap_gate_refuses_live_data(self):
        with self.assertRaises(RuntimeError):
            release.overlap_gate('new','old',Path('/opt/arenaturka-astro/data'))

    def test_asset_collision_does_not_replace_old_page_scripts(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(bg,'ASSETS',Path(tmp)/'assets'/'_astro'):
            def copy(args, check):
                folder = Path(args[-1])
                folder.mkdir()
                (folder/'page.hash.js').write_text(folder.name)
            with patch.object(bg.subprocess,'run',side_effect=copy):
                with self.assertRaisesRegex(RuntimeError,'Different bundle'):
                    bg.publish_assets(['old','new'])
            self.assertEqual((bg.ASSETS/'page.hash.js').read_text(),'old')

    def test_failed_worker_upgrade_keeps_original_web_and_restores_selection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'deploy').mkdir()
            release.write_runtime_image(root, 'old-tag','payment')
            log = root/'access.log'
            log.touch()
            actions = []
            def compose(path, *args, **kwargs):
                actions.append(args)
            with patch.object(bg,'ACCESS',log), patch.object(bg,'active_slot',return_value='web'), \
                    patch.object(bg,'probe'), patch.object(bg,'prepare_proxy'), patch.object(bg,'publish_assets'), \
                    patch.object(release,'command',return_value=''), patch.object(release,'ready'), \
                    patch.object(release,'ready_runtime'), patch.object(release,'smoke'), \
                    patch.object(release,'available_kib',return_value=2048*1024), \
                    patch.object(release,'inspect',return_value={'Image':'new','RestartCount':0,'State':{'OOMKilled':False}}), \
                    patch.object(release,'compose_command',side_effect=compose), \
                    patch.object(release,'verify_workers',side_effect=[RuntimeError('worker error'),None]):
                with self.assertRaisesRegex(RuntimeError,'worker error'):
                    release.rollout(root,'web','green','new-tag','new','old',self.fail)
            self.assertTrue(all('web' not in action for action in actions))
            self.assertEqual(actions[-1], ('rm','-f','green'))
            self.assertEqual(release.runtime_config(root), ('old','payment'))
