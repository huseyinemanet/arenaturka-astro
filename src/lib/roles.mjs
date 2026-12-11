// Shared, deny-by-default policy. Groups/ranks never grant capabilities.
export const roles=Object.freeze({member:'Üye',writer:'Yazar',editor:'Editör',admin:'Yönetici'});
export const OWNER_MEMBER_ID=1;
export const canDeleteContent=principal=>principal?.auth_kind==='member'&&principal.member_id===OWNER_MEMBER_ID&&principal.role==='admin';
export const destructiveAction=action=>/^(delete-|trash-)/.test(action)||action==='archive-post';
export const isStaff=role=>['writer','editor','admin'].includes(role);
export const principalRole=principal=>!principal?'member':principal.auth_kind==='member'?principal.role:principal.auth_kind==='newsroom'?'automation':'admin';
/** @param {any} principal @returns {principal is import('./session-types').MemberAdminSession} */
export const isWriter=principal=>principalRole(principal)==='writer';
export const staffHome=principal=>isWriter(principal)?'/admin/yazilarim':principalRole(principal)==='editor'?'/admin/haberler':'/admin';
export function routeAllowed(principal,path,method='GET'){
 if(/^\/(?:api\/content-transfers|admin\/icerik-aktarimi)(?:\/|$)/.test(path)&&!canDeleteContent(principal))return false;
 const role=principalRole(principal),read=['GET','HEAD'].includes(method);
 if(role==='admin'||role==='automation')return true;
 if(!isStaff(role))return false;
 if(path==='/admin'||path==='/api/manage')return true;
 if(read&&(/^\/admin\/duzenle\/(yeni|[1-9]\d*)$/.test(path)||['/api/media','/api/tags','/api/post-game-search','/api/albums'].includes(path)||/^\/api\/albums\/[1-9]\d*$/.test(path)))return true;
 if(role==='writer')return read&&path==='/admin/yazilarim';
 return read&&(/^\/admin\/(haberler|yazilar|sayfalar|medya|kategoriler|etiketler|yorumlar|anketler)(\/|$)/.test(path)||path==='/admin/gecmis'||path==='/api/jobs');
}
const editorialActions=new Set(['inline-edit-post','save-post','publish-post','archive-post','restore-post','delete-post','save-page','set-page-footer','trash-page','restore-page','delete-page','reorder-pages','save-category','delete-category','reorder-categories','save-tag','delete-tag','delete-tags','save-album','delete-album','save-media','restore-media-revision','rollback-media-propagation','upload-media','delete-media','restore-content-revision','save-poll','copy-poll','close-poll','reopen-poll','trash-poll','restore-poll','delete-poll','delete-comment','moderate-comment','bulk-comments','comment-note','resolve-comment-reports']);
export function actionAllowed(principal,action){
 const role=principalRole(principal);
 if(destructiveAction(action)&&!canDeleteContent(principal))return false;
 if(role==='admin'||role==='automation')return true;
 if(!isStaff(role))return false;
 if(action==='logout')return true;
 return role==='editor'?editorialActions.has(action):['save-post','upload-media'].includes(action);
}
export const permissionDenied=()=>Response.json({ok:false,error:'Bu işlem için yetkin bulunmuyor.',message:'Bu işlem için yetkin bulunmuyor.'},{status:403,headers:{'Cache-Control':'private, no-store'}});
export function writerPostAllowed(principal,post){return !isWriter(principal)||!!post&&Number(post.author_id)===principal.member_id&&post.status==='draft';}
