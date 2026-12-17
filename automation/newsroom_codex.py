"""ChatGPT-only Codex invocation; no API credentials or user tool configuration."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

APP_CLI = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'


def codex_binary():
    return os.environ.get('ARENA_NEWSROOM_CODEX') or shutil.which('codex') or (APP_CLI if Path(APP_CLI).is_file() else None)


def chatgpt_env():
    # Preserve the existing login/keychain; never copy credentials into the workspace.
    env = dict(os.environ)
    for key in list(env):
        if key.startswith(('OPENAI_', 'CODEX_API_', 'AZURE_OPENAI_')) or key in ('CODEX_INTERNAL_ORIGINATOR_OVERRIDE', 'CODEX_THREAD_ID'):
            env.pop(key)
    env['ARENA_NEWSROOM_MANAGED'] = '1'
    return env


def require_chatgpt(binary, env, cwd):
    result = subprocess.run([binary, '-c', 'forced_login_method="chatgpt"',
                             'login', 'status'], env=env, cwd=cwd, capture_output=True, text=True, timeout=15)
    if result.returncode or 'Logged in using ChatGPT' not in result.stdout + result.stderr:
        raise ValueError('codex_chatgpt_login_required')


def command(binary, root, token, slot, prompt):
    config = {
        'forced_login_method': 'chatgpt', 'model_provider': 'openai',
        'approval_policy': 'never', 'web_search': 'disabled',
        'mcp_servers.newsroom.command': sys.executable,
        'mcp_servers.newsroom.args': ['-B', str(root/'automation/newsroom_codex_tools.py'), slot],
        'mcp_servers.newsroom.env': {'ARENA_NEWSROOM_TOKEN': token, 'ARENA_NEWSROOM_MANAGED': '1'},
        'mcp_servers.newsroom.required': True,
        'mcp_servers.newsroom.tool_timeout_sec': 180,
        **{'mcp_servers.newsroom.tools.'+name+'.approval_mode': 'approve' for name in ('read','write','command')},
    }
    args = [binary, 'exec', '--ignore-user-config', '--ephemeral', '--json',
            '--skip-git-repo-check', '--sandbox', 'read-only']
    for feature in ('shell_tool', 'multi_agent', 'multi_agent_v2', 'plugins', 'apps',
                    'computer_use', 'in_app_browser', 'image_generation', 'hooks', 'memories'):
        args += ['--disable', feature]
    for key, value in config.items():
        # JSON strings/arrays are TOML-compatible; inline tables need TOML '='.
        encoded = ('{'+', '.join(json.dumps(k)+' = '+json.dumps(v) for k,v in value.items())+'}') if isinstance(value,dict) else json.dumps(value)
        args += ['-c', key+'='+encoded]
    args += [prompt + '\n\nCodex arayuzu: kabuk kullanma. Belgeleri ve kanitlari newsroom read ile oku. '
             'Dosyalari yalniz .editorial/runs/'+slot+'/inputs/ altina newsroom write ile yaz. '
             'Python komutlarini newsroom command aracina args listesi olarak ver '
             '(python3 automation/newsroom.py onekini ve --token secenegini ekleme; arac ekler). '
             'Ilk olarak guncel BRIEF ve devam planini oku. Tamamlanmis haberleri tekrar uretme. '
             'Belirsiz CMS yazilarini reconcile-event ile uzlastir. Sure siniri ilk modelden baslar.']
    return args


def parse_result(path):
    result = {'is_error': True, 'result': 'Codex returned no completed turn'}
    completed = False
    errors = []
    for line in Path(path).read_text().splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('type') == 'turn.completed':
            completed = True
            result['usage'] = event.get('usage')
        if event.get('type') == 'turn.failed':
            completed = False
        if event.get('type') in ('turn.failed', 'error'):
            errors.append(str(event.get('error', event.get('message', 'Codex error'))))
    result.update(is_error=not completed, result='\n'.join(errors) if not completed else '')
    return result
