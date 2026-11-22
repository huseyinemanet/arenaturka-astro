import {createHash} from 'node:crypto';
import {one,run} from './db.mjs';

// Newsroom automation contract (draft by default; publication only when status is 'published' is sent explicitly). Event keys are stored hashed; the binding of a
// key to its draft is written in the same content transaction as the draft.
export const NEWSROOM_SECTIONS=['oyun','teknoloji','otomobil','eglence','rehber'];
export const NEWSROOM_FIELDS=new Set(['csrf','event_key','id','version','status','title','slug','content','excerpt','category_id','author_id','cover','tag_ids','new_tags','game_id','section']);
export const NEWSROOM_BODY_LIMIT=2*1024*1024;
const sha256=value=>createHash('sha256').update(value).digest('hex');
export const newsroomKeyHash=key=>sha256('newsroom-event\0'+key);

/** @typedef {{keyHash:string,requestHash:string}} NewsroomBinding */
/** @typedef {{event_key_hash:string,post_id:number,request_hash:string,change_id:string,created_at:number,updated_at:number}} NewsroomDraftRow */

const positive=value=>Number.isSafeInteger(value)&&value>0;
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const fail=(message,code='invalid',status=400)=>({error:message,code,status});

// Strict input: unknown fields, publication states and malformed values are
// rejected before any database work so the endpoint can never publish.
export function parseNewsroomDraft(body){
 if(!body||typeof body!=='object'||Array.isArray(body))return fail('JSON nesnesi gerekli.');
 const unknown=Object.keys(body).filter(key=>!NEWSROOM_FIELDS.has(key));
 if(unknown.length)return fail('Desteklenmeyen alan: '+unknown.slice(0,5).join(', '));
 if(body.status!==undefined&&body.status!=='draft'&&body.status!=='published')return fail('Bu uç nokta yalnız taslak kaydeder veya yayınlar.','draft_only',403);
 const key=typeof body.event_key==='string'?body.event_key.trim():'';
 if(!key||key.length>200||/[\u0000-\u001f\u007f]/.test(key))return fail('Geçerli bir event_key gerekli.');
 const id=body.id===undefined?0:body.id;
 if(id!==0&&!positive(id))return fail('Geçersiz haber kimliği.');
 if(id&&!positive(body.version))return fail('Güncelleme için editörün yakaladığı sürüm gerekli.','conflict',409);
 if(!id&&body.version!==undefined)return fail('Yeni taslak sürüm almaz.');
 if(!text(body.title,300)||!text(body.content,NEWSROOM_BODY_LIMIT))return fail('Başlık ve içerik gerekli.');
 for(const [name,max] of [['slug',200],['excerpt',500],['cover',2000]])if(body[name]!==undefined&&body[name]!==null&&!text(body[name],max))return fail('Geçersiz alan: '+name);
 if(!positive(body.category_id)||!positive(body.author_id))return fail('Kategori ve yazar kimliği gerekli.');
 if(body.tag_ids!==undefined&&(!Array.isArray(body.tag_ids)||body.tag_ids.length>50||!body.tag_ids.every(positive)))return fail('Geçersiz etiket seçimi.');
 if(body.new_tags!==undefined&&(!Array.isArray(body.new_tags)||body.new_tags.length>50||!body.new_tags.every(name=>text(name,150)&&name.trim())))return fail('Geçersiz yeni etiket.');
 // Every news item must carry a cover, tags and a related game; nothing is left blank.
 if(typeof body.cover!=='string'||!body.cover.trim())return fail('Kapak görseli zorunlu.','required_field');
 const tagCount=(body.tag_ids?.length||0)+(body.new_tags?.length||0);
 if((!id||body.tag_ids!==undefined||body.new_tags!==undefined)&&tagCount<1)return fail('En az bir etiket zorunlu.','required_field');
 if(body.game_id!==undefined&&!positive(body.game_id))return fail('Geçersiz oyun kimliği.');
 if(body.section!==undefined&&!NEWSROOM_SECTIONS.includes(body.section))return fail('Geçersiz bölüm.');
 // Only game news must be tied to a catalog game; other sections never are.
 if(!id&&body.game_id===undefined&&(body.section===undefined||body.section==='oyun'))return fail('İlgili oyun zorunlu; oyun yoksa önce katalogda oluşturun.','required_field');
 const draft={id,game_id:body.game_id??null,status:body.status??'draft',title:body.title,slug:body.slug??'',content:body.content,excerpt:body.excerpt??'',category_id:body.category_id,author_id:body.author_id,cover:body.cover??'',
  tag_ids:body.tag_ids===undefined?null:[...new Set(body.tag_ids)].sort((a,b)=>a-b),new_tags:body.new_tags===undefined?null:body.new_tags.map(name=>name.trim())};
 // The captured version is excluded: a retry must resend the same version anyway.
 return {key,version:id?body.version:undefined,draft,binding:{keyHash:newsroomKeyHash(key),requestHash:sha256(JSON.stringify(draft))}};
}

export function newsroomDraftForm(draft,version,csrf){
 const form=new FormData();
 const fields={action:'save-post',csrf,id:draft.id||'',version:version??'',title:draft.title,slug:draft.slug,content:draft.content,excerpt:draft.excerpt,category_id:draft.category_id,author_id:draft.author_id,cover:draft.cover||'',...(draft.game_id?{post_game_id:draft.game_id}:{}),status:draft.status||'draft'};
 for(const [key,value] of Object.entries(fields))form.append(key,String(value));
 if(draft.tag_ids||draft.new_tags){
  form.append('tag_picker','1');
  for(const tag of draft.tag_ids||[])form.append('tag_ids',String(tag));
  for(const name of draft.new_tags||[])form.append('new_tags',name);
 }
 return form;
}

/** @returns {NewsroomDraftRow|undefined} */
export const newsroomBinding=keyHash=>one('SELECT * FROM newsroom_drafts WHERE event_key_hash=?',keyHash);
const latestChange=id=>one("SELECT change_id FROM content_revisions WHERE kind='post' AND entity_id=? ORDER BY version DESC LIMIT 1",id)?.change_id;

// Describes a binding against the current record. unchanged_since_write means the
// latest saved state is still the one produced by the bound request.
export function newsroomBindingState(row){
 if(!row)return null;
 const post=one('SELECT status FROM posts WHERE id=?',row.post_id),version=Number(one("SELECT version FROM content_versions WHERE kind='post' AND entity_id=? AND deleted=0",row.post_id)?.version||0);
 return {id:row.post_id,exists:!!post,status:post?.status??null,version:post?version:null,unchanged_since_write:!!post&&latestChange(row.post_id)===row.change_id};
}

// A retry of an already committed request returns the original result instead
// of creating a second draft or reporting its own write as a conflict.
export function newsroomReplay(parsed){
 const row=newsroomBinding(parsed.binding.keyHash);
 if(!row)return null;
 const state=newsroomBindingState(row);
 if(!state?.exists)return {error:'Bu olay için oluşturulan taslak silinmiş; yeniden oluşturulmaz.',code:'deleted',status:410,id:row.post_id};
 if(parsed.draft.id&&parsed.draft.id!==row.post_id)return {error:'Bu event_key başka bir taslağa bağlı.',code:'bound_elsewhere',status:409,id:row.post_id};
 if(row.request_hash===parsed.binding.requestHash&&state.unchanged_since_write)return state.status===parsed.draft.status?{replayed:true,id:row.post_id,version:state.version}:{error:'Bu kaydın durumu artık istenen durum değil.',code:'not_draft',status:409,id:row.post_id};
 if(!parsed.draft.id)return {error:'Bu olay için taslak zaten var; yakalanan sürümle güncelleyin.',code:'already_created',status:409,id:row.post_id};
 return null;
}

// Runs inside withContentWrite, after the captured version matched.
export function newsroomDraftGuard(id,binding){
 if(id&&one('SELECT status FROM posts WHERE id=?',id)?.status!=='draft')return {error:'Yalnız taslak haberler bu uç noktayla güncellenebilir.',code:'not_draft',status:409};
 const row=newsroomBinding(binding.keyHash);
 if(row&&row.post_id!==id)return {error:'Bu event_key başka bir taslağa bağlı.',code:'bound_elsewhere',status:409};
 return null;
}

export function bindNewsroomDraft(id,binding,now){
 const change=one('SELECT change_id FROM content_write_context WHERE id=1')?.change_id;
 if(!change)throw new Error('Newsroom binding requires a content write');
 // A no-op save creates no revision; keep the earlier request as the binding then.
 const created=!!one("SELECT 1 FROM content_revisions WHERE kind='post' AND entity_id=? AND change_id=?",id,change);
 if(created)run('INSERT INTO newsroom_drafts VALUES(?,?,?,?,?,?) ON CONFLICT(event_key_hash) DO UPDATE SET request_hash=excluded.request_hash,change_id=excluded.change_id,updated_at=excluded.updated_at',binding.keyHash,id,binding.requestHash,change,now,now);
 else if(!newsroomBinding(binding.keyHash))run('INSERT INTO newsroom_drafts VALUES(?,?,?,?,?,?)',binding.keyHash,id,binding.requestHash,change,now,now);
}
