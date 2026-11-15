import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

// Server-side fetch of a publisher image for the draft-only newsroom import.
// The destination is attacker-influenced (it comes from a source article), so
// every hop must be a public HTTPS host on port 443. The address is checked at
// connect time through the socket lookup, which also closes DNS rebinding.

export class RemoteImageError extends Error{
 /** @param {string} message @param {string} code @param {number} [status] */
 constructor(message,code,status=400){super(message);this.name='RemoteImageError';this.code=code;this.status=status;}
}

const blocked=new net.BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],
 ['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])
 blocked.addSubnet(address,prefix,'ipv4');
// ::ffff:0:0/96 is deliberately absent: net.BlockList matches it against every
// IPv4 address. Mapped addresses are unwrapped in publicAddress instead.
for(const [address,prefix] of [['::',128],['::1',128],['64:ff9b::',96],['64:ff9b:1::',48],['100::',64],['2001::',23],['2001:db8::',32],
 ['2002::',16],['fc00::',7],['fe80::',10],['fec0::',10],['ff00::',8]])
 blocked.addSubnet(address,prefix,'ipv6');

/** @param {string} address */
export function publicAddress(address){
 const family=net.isIP(address);
 if(!family)return false;
 // IPv4-mapped IPv6 is judged by the IPv4 address it carries.
 const mapped=family===6&&/^(?:0{0,4}:){0,5}:?ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
 if(mapped)return publicAddress(mapped[1]);
 const hex=family===6&&/^(?:0{0,4}:){0,5}:?ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
 if(hex){const high=parseInt(hex[1],16),low=parseInt(hex[2],16);return publicAddress([high>>8,high&255,low>>8,low&255].join('.'));}
 return !blocked.check(address,family===4?'ipv4':'ipv6');
}

/** Socket lookup that refuses a host when any of its addresses is not public. */
export function safeLookup(resolve=dns.lookup){
 return (hostname,options,callback)=>{
  if(typeof options==='function'){callback=options;options={};}
  resolve(hostname,{all:true,verbatim:true},(error,addresses)=>{
   if(error)return callback(error);
   if(!addresses.length||!addresses.every(entry=>publicAddress(entry.address)))
    return callback(new RemoteImageError('Görsel adresi herkese açık bir sunucuya çözülmüyor.','blocked_address'));
   if(options?.all)return callback(null,addresses);
   callback(null,addresses[0].address,addresses[0].family);
  });
 };
}

/** @param {string|URL} value */
export function checkedUrl(value){
 let url;
 try{url=new URL(String(value));}catch{throw new RemoteImageError('Geçerli bir görsel adresi gerekli.','invalid_url');}
 if(url.protocol!=='https:'||url.username||url.password||(url.port&&url.port!=='443'))
  throw new RemoteImageError('Yalnız standart HTTPS görsel adresleri kabul edilir.','invalid_url');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 if(!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||(net.isIP(host)&&!publicAddress(host)))
  throw new RemoteImageError('Görsel adresi herkese açık bir sunucuya çözülmüyor.','blocked_address');
 url.hash='';
 return url;
}

const REDIRECTS=new Set([301,302,303,307,308]);

function once(url,{maxBytes,timeoutMs,request,lookup}){
 return new Promise((resolve,reject)=>{
  const fail=error=>{req.destroy();reject(error);};
  const req=request(url,{method:'GET',agent:false,lookup,timeout:timeoutMs,
   headers:{'User-Agent':'ArenaTurkaNewsroom/1.0 (+https://arenaturka.com/iletisim)',Accept:'image/avif,image/webp,image/png,image/jpeg,image/gif'}},response=>{
   const status=response.statusCode||0;
   if(REDIRECTS.has(status)){response.resume();return resolve({redirect:response.headers.location||''});}
   if(status!==200){response.resume();return reject(new RemoteImageError('Kaynak görsel alınamadı (HTTP '+status+').','fetch_failed',502));}
   const declared=Number(response.headers['content-length']||0);
   if(declared>maxBytes)return fail(new RemoteImageError('Görsel boyut sınırını aşıyor.','too_large',413));
   const chunks=[];let size=0;
   response.on('data',chunk=>{size+=chunk.length;if(size>maxBytes)fail(new RemoteImageError('Görsel boyut sınırını aşıyor.','too_large',413));else chunks.push(chunk);});
   response.on('end',()=>{if(size<=maxBytes)resolve({bytes:Buffer.concat(chunks)});});
   response.on('error',error=>reject(error instanceof RemoteImageError?error:new RemoteImageError('Kaynak görsel okunamadı.','fetch_failed',502)));
  });
  req.on('timeout',()=>fail(new RemoteImageError('Kaynak görsel zaman aşımına uğradı.','timeout',504)));
  req.on('error',error=>reject(error instanceof RemoteImageError?error:
   error?.cause instanceof RemoteImageError?error.cause:new RemoteImageError('Kaynak görsele bağlanılamadı.','fetch_failed',502)));
  req.end();
 });
}

/**
 * @param {string} input
 * @param {{maxBytes:number,timeoutMs?:number,maxRedirects?:number,request?:typeof https.request,lookup?:Function}} options
 * @returns {Promise<{bytes:Buffer,url:string}>}
 */
export async function fetchRemoteImage(input,{maxBytes,timeoutMs=15000,maxRedirects=3,request=https.request,lookup=safeLookup()}){
 let url=checkedUrl(input);
 for(let hop=0;hop<=maxRedirects;hop++){
  const result=await once(url,{maxBytes,timeoutMs,request,lookup});
  if(result.bytes)return {bytes:result.bytes,url:url.href};
  if(!result.redirect)throw new RemoteImageError('Kaynak görsel yönlendirmesi geçersiz.','fetch_failed',502);
  // Every hop is re-validated; a redirect can never reach a private address.
  url=checkedUrl(new URL(result.redirect,url));
 }
 throw new RemoteImageError('Kaynak görsel çok fazla yönlendirme yaptı.','too_many_redirects',502);
}
