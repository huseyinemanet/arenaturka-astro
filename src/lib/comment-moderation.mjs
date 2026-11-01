import {containsPattern} from './sql-search.mjs';
import {all,one,run} from './db.mjs';
import {siteSetting} from './site-settings.mjs';
export const stateLabels={pending:'İnceleme',approved:'Onaylı',hidden:'Gizli',spam:'Spam',trash:'Çöp kutusu'};
export const moderationSelect=`SELECT c.*,COALESCE(m.state,c.status) moderation_state,COALESCE(m.version,0) version,COALESCE(m.reasons,'[]') reasons,g.author_email private_email,p.title,p.slug,u.registered_at,
 (SELECT COUNT(*) FROM comment_reports r WHERE r.comment_id=c.id AND r.resolved_at IS NULL) reports
 FROM comment_entries c LEFT JOIN comment_moderation m ON m.comment_id=c.id LEFT JOIN guest_comments g ON c.origin='guest' AND g.id=-c.id JOIN posts p ON p.id=c.post_id LEFT JOIN members u ON u.id=c.author_id`;
/** @typedef {{id:number,post_id:number,author_id:number|null,author_name:string,content:string,created_at:number,status:string,origin:string,moderation_state:string,version:number,reasons:string,private_email:string|null,title:string,slug:string,registered_at:number|null,reports:number}} ModerationComment */
/** @returns {ModerationComment | undefined} */
export const getComment=id=>/** @type {ModerationComment | undefined} */(one(moderationSelect+' WHERE c.id=?',id));
export function moderateComment(id,version,state,actor,note=''){
 const row=getComment(id);
 if(!row)return {error:'Yorum bulunamadı.',status:404};
 if(!Number.isSafeInteger(version)||version!==row.version)return {error:'Yorum başka bir işlemle değişti. Sayfayı yenileyin.',status:409};
 if(!Object.hasOwn(stateLabels,state)||note.length>2000)return {error:'Geçersiz işlem.',status:400};
 const base=state==='approved'?'approved':state==='pending'&&row.origin==='guest'?'pending':'hidden';
 run('UPDATE '+(row.origin==='guest'?'guest_comments':'comments')+' SET status=? WHERE id=?',base,Math.abs(id));
 run('UPDATE comment_moderation SET state=? WHERE comment_id=?',state,id);
 run('INSERT INTO comment_audit(comment_id,actor,operation,before_state,after_state,note,created_at) VALUES(?,?,?,?,?,?,?)',id,actor,state,row.moderation_state,state,note,Math.floor(Date.now()/1000));
 return {ok:true};
}
export const normalizedComment=text=>String(text).replace(/<[^>]*>/g,' ').normalize('NFKC').toLocaleLowerCase('tr').replace(/\s+/g,' ').trim();
export function classifyComment({text,content,memberId,email,now}){
 const reasons=[];
 const links=text.match(/(?:https?:\/\/|www\.)[^\s<>]+/gi)||[];
 if(links.length)reasons.push('Bağlantı içeriyor');
 const domains=siteSetting('comment_blocked_domains').split(/[\n,]+/).map(v=>v.trim().toLowerCase()).filter(Boolean);
 const blocked=links.some(link=>{try{const host=new URL(link.startsWith('www.')?'https://'+link:link).hostname.toLowerCase();return domains.some(d=>host===d||host.endsWith('.'+d));}catch{return true;}});
 if(blocked)reasons.push('Engellenen veya geçersiz bağlantı');
 const normalized=normalizedComment(text);
 const words=siteSetting('comment_blocked_words').split('\n').map(normalizedComment).filter(Boolean);
 if(words.some(word=>normalized.includes(word)))reasons.push('Kelime filtresi');
 const recent=all('SELECT content FROM guest_comments WHERE (member_id=? AND ?>0 OR author_email=?) AND created_at>? ORDER BY created_at DESC LIMIT 50',memberId||0,memberId||0,email,now-86400);
 if(recent.some(c=>normalizedComment(c.content)===normalizedComment(content)))reasons.push('Tekrarlanan metin');
 if(recent.length>=3)reasons.push('Sık gönderim');
 let state=blocked||reasons.includes('Tekrarlanan metin')?'spam':'pending';
 // Trust is tied to an authenticated member, never an unverified guest email.
 if(!reasons.length&&memberId&&siteSetting('comment_auto_approve')==='1'){
  const counts=one(`SELECT SUM(c.status='approved') approved,SUM(COALESCE(m.state,c.status) IN ('spam','hidden','trash')) rejected FROM comment_entries c LEFT JOIN comment_moderation m ON m.comment_id=c.id WHERE c.author_id=?`,memberId);
  if(Number(counts.approved)>=Number(siteSetting('comment_trust_count'))&&!Number(counts.rejected))state='approved';
 }
 return {state,reasons};
}
export function recordClassification(id,result,now){
 const base=result.state==='approved'?'approved':result.state==='spam'?'hidden':'pending';
 run('UPDATE guest_comments SET status=? WHERE id=?',base,Math.abs(id));
 run('UPDATE comment_moderation SET state=?,reasons=? WHERE comment_id=?',result.state,JSON.stringify(result.reasons),id);
 run("INSERT INTO comment_audit(comment_id,actor,operation,before_state,after_state,note,created_at) VALUES(?,'system','rules','new',?,?,?)",id,result.state,result.reasons.join(', '),now);
}
export function listComments(params,limit=20,offset=0){
 const where=[],args=[];
 const q=(params.get('q')||'').trim().slice(0,150),state=params.get('durum');
 if(q){where.push('(c.content LIKE ? ESCAPE \'!\' OR c.author_name LIKE ? ESCAPE \'!\')');args.push(containsPattern(q),containsPattern(q));}
 if(Object.hasOwn(stateLabels,state)){where.push('COALESCE(m.state,c.status)=?');args.push(state);}else where.push("COALESCE(m.state,c.status)!='trash'");
 for(const [key,column] of [['haber','c.post_id'],['uye','c.author_id']])if(/^\d+$/.test(params.get(key)||'')){where.push(column+'=?');args.push(Number(params.get(key)));}
 if(params.get('eposta')){where.push('g.author_email=?');args.push(params.get('eposta').slice(0,254));}
 for(const [key,op,delta] of [['baslangic','>=',0],['bitis','<',86400]]){const value=params.get(key);if(/^\d{4}-\d{2}-\d{2}$/.test(value||'')){const ts=Date.parse(value+'T00:00:00+03:00')/1000;if(Number.isFinite(ts)){where.push('c.created_at'+op+'?');args.push(ts+delta);}}}
 if(params.get('baglanti')==='1')where.push("(c.content LIKE '%http://%' OR c.content LIKE '%https://%' OR c.content LIKE '%www.%')");
 if(params.get('sikayet')==='1')where.push('EXISTS(SELECT 1 FROM comment_reports r WHERE r.comment_id=c.id AND r.resolved_at IS NULL)');
 const sql=moderationSelect+' WHERE '+where.join(' AND ');
 return {rows:/** @type {ModerationComment[]} */(all(sql+' ORDER BY c.created_at DESC,c.id DESC LIMIT ? OFFSET ?',...args,limit,offset)),total:one('SELECT COUNT(*) n FROM ('+sql+')',...args).n};
}
