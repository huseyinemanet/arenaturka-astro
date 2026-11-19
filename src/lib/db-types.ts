// SQL projection contracts. node:sqlite returns numbers unless bigint reads are enabled;
// this application does not enable them. A query must select the declared fields.
export type CategoryRow = {id:number; name:string; description:string; slug:string; cover_url?:string|null};
export type MemberRow = {
 id:number; login:string; display_name:string; email:string; registered_at:number;
 role:string; source_active:number; assigned_group_id:number|null;
};
export type PostRow = {
 id:number; title:string; slug:string; content:string; excerpt:string; category_id:number;
 author_id:number; status:'published'|'draft'|'archived'; created_at:number; updated_at:number;
 cover:string|null; source_message_id:number|null; source_hash:string|null; search_text:string;
};
export type PostWithAuthor = PostRow & {
 seo_modified?:number; category:string; category_slug:string; author:string; author_login:string; comment_count:number;
};
export type MediaRow = {
 id:number; filename:string; original_url:string|null; cloudinary_url:string|null; sha256:string;
 mime:string; size:number; created_at:number; alt:string; title:string; caption:string; description:string;
};
export type TagRow = {
 id:number; name:string; normalized:string; letter:string; source_usage_count:number;
 created_at:number; description:string;
};
export type PageRow = {
 id:number; title:string; slug:string; content:string; status:'draft'|'published'|'trash';
 footer_visible:number; menu_order:number; layout:string; created_at:number; updated_at:number;
};
export type MemberGroupRow = {
 id:number; name:string; description:string; kind:'automatic'|'manual'; color:string; min_comments:number|null;
};
export type PollRow = {
 id:number; question:string; status:'draft'|'published'|'trash'; duration_seconds:number|null;
 published_at:number|null; ends_at:number|null; closed_at:number|null; created_at:number; updated_at:number;
};
export type PollOptionRow = {id:number; poll_id:number; label:string; position:number; votes:number};
export type PollWithOptions = PollRow & {total:number; options:PollOptionRow[]};
export type ErrorLogRow = {
 id:number; created_at:number; status:number; method:string; url:string; actor:string;
 ip:string; message:string; stack:string; request_id:string;
};
export type SettingsResult = {
 saved?:boolean; error?:string; errors?:Record<string,string>; values?:Record<string,string>; status?:number;
};

// Lightweight list projection; the body is intentionally empty and derived card
// text is derived after paging, within the same SQL read snapshot.
export type PostCard = Omit<PostWithAuthor,'source_message_id'|'source_hash'|'search_text'> & {card_summary?:string};
