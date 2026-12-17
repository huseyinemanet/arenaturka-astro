"""Small stdio MCP bridge to the existing newsroom CLI, never a general shell."""
import json
import os
from pathlib import Path
import subprocess
import sys
from newsroom import Newsroom

ROOT = Path(__file__).resolve().parents[1]
QUERY = {'read-article', 'read-part', 'official-sources', 'tags', 'albums', 'internal-links',
         'verify-preview', 'verify-anon', 'reconcile-event', 'game-find', 'game-add'}
FLAGS = {
    **{name: set() for name in QUERY},
    'read-part': {'--part'}, 'import-image': {'--alt'},
    'record': {'--event'}, 'checkpoint': {'--event'}, 'source': {'--event'},
    'save-draft': {'--event'}, 'update-proposal': {'--event'},
    'game-add': {'--igdb-id'}, 'game-info': {'--game-id'},
    'game-profile': {'--game-id', '--summary-file', '--storyline-file'},
    'renew': set(), 'complete': set(), 'fail': {'--reason'},
}
FILE_FLAGS = {'--event', '--summary-file', '--storyline-file'}


class Bridge:
    def __init__(self, root, slot, token, room=None):
        self.root = Path(root).resolve()
        self.room = room or Newsroom(self.root/'.editorial')
        self.slot, self.token = slot, token
        self.runs = (self.root/'.editorial/runs').resolve()
        self.inputs = self.runs/slot/'inputs'
        if not self.inputs.resolve().is_relative_to(self.runs):
            raise ValueError('Invalid slot')

    def path(self, value):
        path = (self.root/value).resolve()
        docs = (self.root/'automation').resolve()
        if (path.is_relative_to(docs) and path.suffix == '.md') or path.is_relative_to(self.runs):
            return path
        raise ValueError('Only editorial documents and run files are accessible')

    def owned(self):
        if not self.token:
            raise ValueError('Read-only login probe')
        self.room.run('renew', self.token)
        if self.room.run('status')['lease']['slot'] != self.slot:
            raise ValueError('Run ownership changed')

    def validate_payload(self, value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key in ('content_file', 'evidence', 'path') and isinstance(item, str):
                    path = self.path(item)
                    if not path.is_relative_to(self.runs):
                        raise ValueError('Payload files must stay in run storage')
                self.validate_payload(item)
        elif isinstance(value, list):
            for item in value:
                self.validate_payload(item)

    def call(self, name, args):
        if name == 'read':
            path = self.path(args['path'])
            if self.token:
                self.owned()
            elif path.is_relative_to(self.runs):
                raise ValueError('Probe can read documents only')
            text = path.read_text()
            offset = max(0, int(args.get('offset', 0)))
            return {'text': text[offset:offset+24000], 'next_offset': offset+24000 if len(text)>offset+24000 else None}
        self.owned()
        if name == 'write':
            path = self.path(args['path'])
            if not path.is_relative_to(self.inputs.resolve()) or path == self.inputs.resolve():
                raise ValueError('Write only to the current run inputs directory')
            content = args['content']
            if len(content.encode()) > 1024*1024:
                raise ValueError('Input exceeds one MiB')
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            # write_private encodes JSON; authored HTML/text must remain exact.
            import tempfile
            fd, tmp = tempfile.mkstemp(dir=path.parent)
            try:
                with os.fdopen(fd, 'w') as out:
                    out.write(content)
                os.replace(tmp, path)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
            return {'ok': True, 'path': str(path)}
        if name != 'command':
            raise ValueError('Unknown tool')
        argv = args['args']
        if not isinstance(argv, list) or not argv or not all(isinstance(v,str) and '\x00' not in v for v in argv):
            raise ValueError('Expected argument list')
        action = argv[0]
        if action not in FLAGS:
            raise ValueError('Command is not allowed')
        positionals = 0
        seen = set()
        i = 1
        while i < len(argv):
            value = argv[i]
            if value.startswith('-'):
                if value not in FLAGS[action] or value in seen or i+1 >= len(argv):
                    raise ValueError('Option is not allowed')
                seen.add(value)
                i += 1
                if value in FILE_FLAGS:
                    path = self.path(argv[i])
                    if not path.is_relative_to(self.inputs.resolve()):
                        raise ValueError('Command inputs must be authored in current run inputs')
                    if value == '--event':
                        self.validate_payload(json.loads(path.read_text()))
                    argv = list(argv)
                    argv[i] = str(path)
            else:
                positionals += 1
            i += 1
        if positionals > (1 if action in QUERY or action == 'import-image' else 0):
            raise ValueError('Unexpected command argument')
        env = {**os.environ, 'ARENA_NEWSROOM_MANAGED': '1', 'PYTHONDONTWRITEBYTECODE': '1'}
        # Inherit the model process group so the runner kills tools on timeout too.
        result = subprocess.run([sys.executable, '-B', str(self.root/'automation/newsroom.py'),
                                 *argv, '--token', self.token], cwd=self.root, env=env,
                                capture_output=True, text=True, timeout=170)
        return {'exit_code': result.returncode, 'output': result.stdout, 'error': result.stderr[-2000:]}


def schema(properties, required):
    return {'type':'object','properties':properties,'required':required,'additionalProperties':False}

TOOLS = [
    {'name':'read','description':'Read editorial .md documents or run evidence, with optional character offset.',
     'inputSchema':schema({'path':{'type':'string'},'offset':{'type':'integer'}},['path'])},
    {'name':'write','description':'Write authored JSON/HTML/text ONLY in .editorial/runs/SLOT/inputs/. Never overwrite evidence.',
     'inputSchema':schema({'path':{'type':'string'},'content':{'type':'string'}},['path','content'])},
    {'name':'command','description':'Execute an existing newsroom action with arguments. No shell. Omit python prefix and --token. Allowed: '+', '.join(sorted(FLAGS)),
     'inputSchema':schema({'args':{'type':'array','items':{'type':'string'}}},['args'])},
]


def main():
    bridge = Bridge(ROOT, sys.argv[1], os.environ.get('ARENA_NEWSROOM_TOKEN',''))
    for line in sys.stdin:
        request = json.loads(line)
        if 'id' not in request:
            continue
        method = request.get('method')
        if method == 'initialize':
            result = {'protocolVersion':request['params']['protocolVersion'],
                      'capabilities':{'tools':{}},'serverInfo':{'name':'newsroom','version':'1.0'}}
        elif method == 'ping':
            result = {}
        elif method == 'tools/list':
            result = {'tools':TOOLS}
        elif method == 'tools/call':
            try:
                value = bridge.call(request['params']['name'],request['params'].get('arguments',{}))
                result = {'content':[{'type':'text','text':json.dumps(value,ensure_ascii=False)}]}
            except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
                result = {'isError':True,'content':[{'type':'text','text':str(error).replace(bridge.token,'[token]') if bridge.token else str(error)}]}
        else:
            print(json.dumps({'jsonrpc':'2.0','id':request['id'],'error':{'code':-32601,'message':'Method not found'}}),flush=True)
            continue
        print(json.dumps({'jsonrpc':'2.0','id':request['id'],'result':result}),flush=True)


if __name__ == '__main__':
    main()
