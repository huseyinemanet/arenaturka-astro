import {containsPattern} from './sql-search.mjs';
import {memberEditorRecords} from './member-editor-data';
import type {CategoryRow,MemberRow,MemberGroupRow} from './db-types';
import {categoryOrderClause} from './category-order.mjs';
import {siteSetting} from './site-settings.mjs';
import {memberLevels} from './member-groups.mjs';
import {all,one,stats,postSelect} from './db.mjs';

// Visual grouping only; administrative permissions continue to use the auth layer.
const managementMemberSql="(m.role IN ('admin','writer','editor') OR EXISTS (SELECT 1 FROM member_groups g WHERE g.id=m.assigned_group_id AND g.kind='manual' AND g.name IN ('Kurucu','Moderatör','Yönetici','Editör')))";
// Pagination follows the global management-first order, including search results.
export function loadManagementSection(section:string,url:URL){
const q=(url.searchParams.get('q')||'').trim().slice(0,150),category=Number(url.searchParams.get('kategori'))||0;
const missingCover=url.searchParams.get('kapak')==='yok';
const status=['published','draft','archived'].includes(url.searchParams.get('durum'))?url.searchParams.get('durum'):'published';
const page=Math.max(1,Math.min(10000,Math.floor(Number(url.searchParams.get('sayfa'))||1))),limit=Number(siteSetting(section==='medya'?'admin_media_page_size':'admin_page_size')),offset=(page-1)*limit;
const categories=all<CategoryRow & {count:number}>("SELECT c.*,COALESCE(NULLIF(m.cloudinary_url,''),'/media/'||m.filename) AS cover_url,COUNT(p.id) count FROM categories c LEFT JOIN category_covers cc ON cc.category_id=c.id LEFT JOIN media m ON m.id=cc.media_id LEFT JOIN posts p ON p.category_id=c.id GROUP BY c.id ORDER BY "+categoryOrderClause);
const s=stats();
let rows=[],total=0,draftSelection=[];
if(section==='haberler'){
 const search=q.toLocaleLowerCase('tr').normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
 const where=" WHERE p.status=? AND (?=0 OR TRIM(COALESCE(p.cover,''))='')"+' AND (?=0 OR p.category_id=?) AND (?=\'\' OR p.search_text LIKE ? ESCAPE \'!\')';
 const args=[status,Number(missingCover),category,category,q,containsPattern(search)];
 rows=all(postSelect.replace('SELECT p.*,',"SELECT p.*,(SELECT submitted_at FROM post_review_requests WHERE post_id=p.id) review_submitted_at,(SELECT version FROM content_versions WHERE kind='post' AND entity_id=p.id) version,")+where+' ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?',...args,limit,offset);total=one<{n:number}>('SELECT COUNT(*) n FROM posts p'+where,...args).n;
 if(status==='draft')draftSelection=all("SELECT p.id,p.title,(SELECT version FROM content_versions WHERE kind='post' AND entity_id=p.id AND deleted=0) version FROM posts p"+where+' ORDER BY p.created_at DESC,p.id DESC LIMIT 100',...args);
}else if(section==='yorumlar'){
 rows=all('SELECT c.*,(SELECT g.author_email FROM guest_comments g WHERE c.origin=\'guest\' AND g.id=-c.id) private_email,p.title,p.slug FROM comment_entries c JOIN posts p ON p.id=c.post_id WHERE (?=\'\' OR c.content LIKE ? ESCAPE \'!\' OR c.author_name LIKE ? ESCAPE \'!\') ORDER BY c.created_at DESC LIMIT ? OFFSET ?',q,containsPattern(q),containsPattern(q),limit,offset);total=one<{n:number}>('SELECT COUNT(*) n FROM comment_entries WHERE (?=\'\' OR content LIKE ? ESCAPE \'!\' OR author_name LIKE ? ESCAPE \'!\')',q,containsPattern(q),containsPattern(q)).n;
}else if(section==='medya'){
 rows=all('SELECT * FROM media WHERE (?=\'\' OR alt LIKE ? ESCAPE \'!\' OR filename LIKE ? ESCAPE \'!\' OR title LIKE ? ESCAPE \'!\' OR caption LIKE ? ESCAPE \'!\') ORDER BY id DESC LIMIT ? OFFSET ?',q,...Array(4).fill(containsPattern(q)),limit,offset);total=one<{n:number}>('SELECT COUNT(*) n FROM media WHERE (?=\'\' OR alt LIKE ? ESCAPE \'!\' OR filename LIKE ? ESCAPE \'!\' OR title LIKE ? ESCAPE \'!\' OR caption LIKE ? ESCAPE \'!\')',q,...Array(4).fill(containsPattern(q))).n;
}else if(section==='uyeler'){
 rows=all('SELECT m.*,'+managementMemberSql+' AS is_management,(SELECT version FROM member_identity_versions WHERE member_id=m.id AND deleted=0) identity_version,(SELECT COUNT(*) FROM posts WHERE author_id=m.id)+(SELECT COUNT(*) FROM comments WHERE author_id=m.id)+(SELECT COUNT(*) FROM guest_comments WHERE member_id=m.id) total_content,(SELECT COUNT(*) FROM posts p WHERE p.author_id=m.id AND p.status=\'published\') posts,(SELECT COUNT(*) FROM comment_entries c WHERE c.author_id=m.id AND c.status=\'approved\') comments FROM members m WHERE (?=\'\' OR display_name LIKE ? ESCAPE \'!\' OR login LIKE ? ESCAPE \'!\') ORDER BY is_management DESC,registered_at DESC,m.id DESC LIMIT ? OFFSET ?',q,containsPattern(q),containsPattern(q),limit,offset);total=one<{n:number}>('SELECT COUNT(*) n FROM members WHERE (?=\'\' OR display_name LIKE ? ESCAPE \'!\' OR login LIKE ? ESCAPE \'!\')',q,containsPattern(q),containsPattern(q)).n;
}
const levels=section==='uyeler'?memberLevels(rows.map(m=>m.id)):new Map();
const manualGroups=section==='uyeler'?all<MemberGroupRow>("SELECT * FROM member_groups WHERE kind='manual' ORDER BY name"):[];
const editMemberId=Number(url.searchParams.get('duzenle'));
const editorMembers=section==='uyeler'?memberEditorRecords([...new Set([...rows.map(m=>m.id),...(Number.isSafeInteger(editMemberId)&&editMemberId>0?[editMemberId]:[])])]):[];
const initialMember=editorMembers.find(m=>m.id===editMemberId)||null;
const memberReturnUrl=new URL(url);memberReturnUrl.searchParams.delete('duzenle');memberReturnUrl.searchParams.delete('kaydedildi');
const transferMembers=section==='uyeler'?all<Pick<MemberRow,'id'|'display_name'>>('SELECT id,display_name FROM members ORDER BY display_name'):[];
return {q,category,missingCover,status,page,limit,categories,s,rows,total,draftSelection,levels,manualGroups,editorMembers,initialMember,memberReturnUrl,transferMembers};
}

export function loadArchivedPostCount(){return one<{n:number}>("SELECT COUNT(*) n FROM posts WHERE status='archived'").n;}
