// Loaded only by the disposable computation child. No database or service keys.
import {scryptSync,timingSafeEqual,randomBytes} from 'node:crypto';
if(typeof process.send!=='function')throw new Error('Password computation requires an isolated IPC child');
export function computePassword(operation,payload){
 const member=operation.endsWith('member'),password=payload?.password;
 if(!['hash-member','verify-member','hash-legacy','verify-legacy'].includes(operation)||typeof password!=='string'||password.length>(member?128:512))throw new Error('invalid-input');
 const derive=salt=>scryptSync(password,salt,64,{N:member?32768:16384,r:8,p:1,maxmem:64*1024*1024});
 if(operation.startsWith('hash-')){
  const salt=payload.salt??randomBytes(16).toString('hex');
  if(!/^[a-f0-9]{32}$/.test(salt))throw new Error('invalid-input');
  return salt+':'+derive(salt).toString('hex');
 }
 const valid=typeof payload.stored==='string'&&/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(payload.stored);
 const [salt,hash]=valid?payload.stored.split(':'):['0'.repeat(32),'0'.repeat(128)];
 return timingSafeEqual(derive(salt),Buffer.from(hash,'hex'))&&valid;
}
