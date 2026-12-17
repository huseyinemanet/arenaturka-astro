"""Provider routing, same-run recovery and the restricted Codex boundary."""
import copy
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo
from newsroom import Newsroom
from newsroom_model import execute, select_provider, providers_waiting, quota_retry, run_model
from newsroom_codex import chatgpt_env, require_chatgpt, command, parse_result
from newsroom_codex_tools import Bridge

DATE = datetime(2026,12,17,11,tzinfo=ZoneInfo('Europe/Istanbul'))


class FallbackTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.clock = patch('newsroom.time.time',return_value=DATE.timestamp())
        self.clock.start(); self.addCleanup(self.clock.stop)
        self.room = Newsroom(self.root/'.editorial')
        start = self.room.run('start')
        self.token, self.slot = start['token'], start['slot']
        self.room.run('model-start', self.token)
        self.output = self.root/'model.json'

    def run_case(self, claude=None, codex_error=None, login_error=False, brief_error=False):
        calls = []
        def run(args, output, timeout, **kwargs):
            self.assertLessEqual(timeout,1800)
            if args[0] == 'claude':
                calls.append('claude')
                output.write_text(json.dumps(claude or {'result':'done'}))
                return (1 if claude else 0), None
            if 'brief' in args:
                calls.append('brief')
                output.write_text(json.dumps({'ok':not brief_error,'cms_session':{'status':'ok'}}))
                return 0,None
            calls.append('codex')
            self.assertEqual(kwargs['env']['ARENA_NEWSROOM_MANAGED'],'1')
            self.assertFalse({'OPENAI_API_KEY','CODEX_API_KEY'} & kwargs['env'].keys())
            if codex_error:
                output.write_text(json.dumps({'type':'turn.failed','error':{'message':codex_error}}))
                return 1,None
            output.write_text(json.dumps({'type':'turn.completed','usage':{'input_tokens':12}}))
            with self.room.locked() as state:
                state['cycles'][self.slot]['completion_requested']={'action':'complete'}
            return 0,None
        with patch('newsroom_codex.codex_binary',return_value='codex'), patch('newsroom_codex.require_chatgpt',side_effect=ValueError('codex_chatgpt_login_required') if login_error else None):
            code = execute(self.room,self.token,self.output,['claude','-p','existing prompt'],run=run,now=lambda:DATE)
        return code,calls

    def test_quota_handoff_preserves_ownership_work_and_deadline(self):
        with self.room.locked() as state:
            state['events']={'published':{'status':'published','cms_id':41},'uncertain':{'status':'publish_intent','cms_id':42}}
            cycle=state['cycles'][self.slot]
            cycle['new_work']=['published','uncertain']
            cycle['completion_requested']={'action':'fail','reason':'quota'}
        before=copy.deepcopy(self.room.run('status'))
        code,calls=self.run_case({'is_error':True,'api_error_status':429,'result':'resets 7pm'})
        self.assertEqual((code,calls),(0,['claude','brief','codex']))
        after=self.room.run('status');cycle=after['cycles'][self.slot]
        self.assertEqual(after['events'],before['events'])
        self.assertEqual(after['lease']['token'],self.token)
        self.assertEqual(cycle['new_work'],before['cycles'][self.slot]['new_work'])
        self.assertEqual(cycle['model_started_at'],DATE.timestamp())
        self.assertEqual([a['provider'] for a in cycle['model_attempts']],['claude','codex'])
        self.assertEqual(cycle['completion_requested']['action'],'complete')
        self.assertEqual(cycle['status'],'running')

    def test_success_or_nonquota_failure_never_calls_codex(self):
        self.assertEqual(self.run_case(),(0,['claude']))
        self.assertEqual(self.run_case({'is_error':True,'result':'authentication failed'}),(1,['claude']))

    def test_successful_article_about_rate_limits_does_not_trigger_fallback(self):
        def run(args, output, timeout):
            self.assertEqual(args[0],'claude')
            output.write_text(json.dumps({'result':'Published news about an API rate limit.'}))
            return 0,None
        self.assertEqual(execute(self.room,self.token,self.output,['claude','-p','prompt'],run=run,now=lambda:DATE),0)
        self.assertEqual(len(self.room.run('status')['cycles'][self.slot]['model_attempts']),1)

    def test_expired_budget_does_not_start_a_process(self):
        with patch('newsroom_model.subprocess.Popen') as spawn:
            self.assertEqual(run_model(['not-a-command'],self.output,0,now=lambda:DATE),(1,'model_timeout'))
            spawn.assert_not_called()

    def test_model_exit_drains_surviving_tool_process(self):
        import time
        marker=self.root/'late-write'
        script="import subprocess,sys; subprocess.Popen([sys.executable,'-c',"+repr("import time; from pathlib import Path; time.sleep(0.3); Path("+repr(str(marker))+").write_text('bad')")+"])"
        run_model([sys.executable,'-c',script],self.output,10,now=lambda:DATE)
        time.sleep(0.4)
        self.assertFalse(marker.exists())

    def test_legacy_cooldown_uses_codex_and_reset_returns_to_claude(self):
        with self.room.locked() as state:state['model_retry_after']=DATE.timestamp()+3600
        self.assertEqual(self.run_case(),(0,['brief','codex']))
        state=self.room.run('status')
        self.assertEqual(select_provider(state,DATE.timestamp()+3599),'codex')
        self.assertEqual(select_provider(state,DATE.timestamp()+3600),'claude')
        with self.room.locked() as state:state['model_retry_after']=DATE.timestamp()-1
        self.assertEqual(self.run_case(),(0,['claude']))
        self.assertNotIn('model_retry_after',self.room.run('status'))

    def test_both_limited_wait_and_retry_primary_at_its_reset(self):
        code,calls=self.run_case({'api_error_status':429,'result':'resets 7pm'},'usage limit reached')
        self.assertEqual(code,1)
        state=self.room.run('status')
        self.assertTrue(providers_waiting(state,DATE.timestamp()))
        self.assertFalse(providers_waiting(state,DATE.timestamp()+1801))
        self.assertEqual(select_provider(state,DATE.replace(hour=19).timestamp()),'claude')
        self.assertEqual(state['cycles'][self.slot]['model_result']['provider'],'codex')

    def test_api_or_missing_chatgpt_login_fails_closed(self):
        self.assertEqual(self.run_case({'api_error_status':429},login_error=True),(1,['claude']))
        state=self.room.run('status')
        self.assertTrue(providers_waiting(state,DATE.timestamp()))
        self.assertEqual(state['cycles'][self.slot]['model_result']['reason'],'codex_chatgpt_login_required')

    def test_refresh_failure_does_not_launch_codex(self):
        self.assertEqual(self.run_case({'api_error_status':429},brief_error=True),(1,['claude','brief']))

    def test_deadline_not_restarted_for_fallback(self):
        with self.room.locked() as state:state['cycles'][self.slot]['model_started_at']=DATE.timestamp()-1801
        self.assertEqual(self.run_case(),(1,[]))

    def test_scheduler_legacy_quota_does_not_block_fallback(self):
        with self.room.locked() as state:
            state['lease']=None
            state['model_retry_after']=DATE.timestamp()+3600
        self.assertEqual(self.room.run('scheduled-start')['status'],'started')
        with self.room.locked() as state:
            state['provider_retry_after']={'claude':DATE.timestamp()+3600,'codex':DATE.timestamp()+900}
        self.assertEqual(self.room.run('scheduled-start')['status'],'cooldown')

    def test_dated_weekly_reset_is_not_retried_every_half_hour(self):
        result={'api_error_status':429,'result':"You've hit your weekly limit · resets Dec 20 at 7pm (Europe/Istanbul)"}
        self.assertEqual(quota_retry(result,DATE),DATE.replace(day=20,hour=19).timestamp())

    def test_auth_env_removes_api_and_custom_endpoint(self):
        with patch.dict(os.environ,{'OPENAI_API_KEY':'secret','CODEX_API_KEY':'secret','OPENAI_BASE_URL':'bad','AZURE_OPENAI_API_KEY':'secret'}):
            env=chatgpt_env()
        for key in ('OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','AZURE_OPENAI_API_KEY'):
            self.assertNotIn(key,env)
        for status,code in [('Logged in using ChatGPT',0),('Logged in using an API key',0),('',1)]:
            with patch('newsroom_codex.subprocess.run',return_value=subprocess.CompletedProcess([],code,'',status)):
                if code or 'ChatGPT' not in status:
                    with self.assertRaisesRegex(ValueError,'chatgpt_login_required'):require_chatgpt('codex',env,self.root)
                else:require_chatgpt('codex',env,self.root)

    def test_command_locks_login_and_tools(self):
        args=command('codex',self.root,'token',self.slot,'prompt')
        for value in ('forced_login_method="chatgpt"','model_provider="openai"','shell_tool','--ignore-user-config','read-only'):
            self.assertIn(value,args)
        self.assertNotIn('--dangerously-bypass-approvals-and-sandbox',args)

    def test_parser_does_not_treat_partial_or_failed_stream_as_success(self):
        for value,expected in [({'type':'turn.started'},True),({'type':'turn.failed','error':{'message':'usage limit'}},True),({'type':'turn.completed'},False)]:
            self.output.write_text(json.dumps(value))
            self.assertEqual(parse_result(self.output)['is_error'],expected)

    def test_bridge_rejects_shell_start_secrets_and_evidence_overwrites(self):
        bridge=Bridge(self.root,self.slot,self.token,self.room)
        for args in (['start'],['token','create'],['record','--token','evil'],['read-article','url',';','ssh','host'],['brief','--output','state.json']):
            with self.assertRaises(ValueError):bridge.call('command',{'args':args})
        for path in ('.editorial/state.json','.editorial/newsroom-token','automation/newsroom.py',f'.editorial/runs/{self.slot}/brief.json','/tmp/outside'):
            with self.assertRaises(ValueError):bridge.call('write',{'path':path,'content':'bad'})
        with self.assertRaises(ValueError):bridge.call('read',{'path':'.editorial/newsroom-token'})
        path=f'.editorial/runs/{self.slot}/inputs/article.html'
        bridge.call('write',{'path':path,'content':'<p>article</p>'})
        self.assertEqual(bridge.call('read',{'path':path})['text'],'<p>article</p>')
        (bridge.inputs/'link').symlink_to(self.root)
        with self.assertRaises(ValueError):bridge.call('write',{'path':str(bridge.inputs/'link/secret'),'content':'bad'})

    def test_bridge_rejects_payload_secret_exfiltration(self):
        bridge=Bridge(self.root,self.slot,self.token,self.room)
        path=f'.editorial/runs/{self.slot}/inputs/draft.json'
        bridge.call('write',{'path':path,'content':json.dumps({'draft':{'content_file':'.editorial/newsroom-token'}})})
        with self.assertRaises(ValueError):bridge.call('command',{'args':['save-draft','--event',path]})

    def test_bridge_preserves_existing_validation_and_managed_completion(self):
        bridge=Bridge(self.root,self.slot,self.token,self.room)
        with patch('newsroom_codex_tools.subprocess.run',return_value=subprocess.CompletedProcess([],1,'{"ok":false,"error":"claim_review required"}','')) as call:
            path=f'.editorial/runs/{self.slot}/inputs/draft.json'
            bridge.call('write',{'path':path,'content':'{}'})
            result=bridge.call('command',{'args':['save-draft','--event',path]})
            self.assertEqual(result['exit_code'],1)
            self.assertIn('claim_review required',result['output'])
            self.assertEqual(call.call_args.kwargs['env']['ARENA_NEWSROOM_MANAGED'],'1')
            self.assertEqual(call.call_args.args[0][-2:],['--token',self.token])


if __name__ == '__main__':unittest.main()
