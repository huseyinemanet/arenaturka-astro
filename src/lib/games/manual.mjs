import {normalize} from './detection.mjs';
import {bumpCatalog} from './repository.mjs';

// Negative provider keys are a local namespace, never IGDB identities. The distant
// refresh deadline also keeps older compatible runtimes from refreshing these rows.
export function createManualGame(db,input,actor,now=Date.now()){
 const invalid=()=>{throw Object.assign(new Error('Oyun adı, HTTPS kaynak bağlantısı ve açıklamasını kontrol et.'),{status:400});};
 const text=(value,max,required=false)=>{
  if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))invalid();
  const result=value.trim();if(required&&!result)invalid();return result;
 };
 const name=text(input.name,200,true),summary=text(input.summary,8000,true),note=text(input.note||'',1000);
 if(!normalize(name)||!actor||/[\u00e2\u00ee\u00fb\u00c2\u00ce\u00db]/.test(name+summary+note))invalid();
 let url;try{url=new URL(text(input.url,2048,true));}catch{invalid();}
 if(url.protocol!=='https:'||url.username||url.password)invalid();
 const existing=db.prepare("SELECT id FROM games WHERE igdb_id<0 AND name=? AND url=?").get(name,url.href);
 if(existing)return existing.id;
 const key=db.prepare('SELECT MIN(0,COALESCE(MIN(igdb_id),0))-1 id FROM games').get().id;
 if(!Number.isSafeInteger(key))invalid();
 const metadata={catalogSource:'manual',summary,identityNote:note};
 const id=Number(db.prepare('INSERT INTO games(igdb_id,name,url,metadata,updated_at,next_at) VALUES(?,?,?,?,?,?)')
  .run(key,name,url.href,JSON.stringify(metadata),now,Number.MAX_SAFE_INTEGER).lastInsertRowid);
 db.prepare("INSERT INTO game_aliases VALUES(?,?,?,'local_verified',?,?)").run(id,name,normalize(name),String(actor),now);
 bumpCatalog(db,now);
 return id;
}
