import {existsSync, readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
const path = '/run/secrets/openai_api_key';
if (process.env.ARENA_ROLE !== 'background') throw new Error('Unexpected game worker role');
if (existsSync(path)) process.env.OPENAI_API_KEY = parseEnv(readFileSync(path, 'utf8')).OPENAI_API_KEY || '';
