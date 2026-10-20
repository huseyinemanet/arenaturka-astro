import type {PostRow,CategoryRow,MemberRow,TagRow} from '../db-types';
import {all,one} from '../db.mjs';
import {categoryOrderClause} from '../category-order.mjs';

export function loadPostEditorOptions(post:PostRow | null){
const categories=all<CategoryRow>('SELECT c.* FROM categories c ORDER BY '+categoryOrderClause),authors=all<Pick<MemberRow,'id'|'display_name'>>('SELECT id,display_name FROM members ORDER BY display_name');
const postTags=post?all<Pick<TagRow,'id'|'name'|'normalized'>>('SELECT t.id,t.name,t.normalized FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=? ORDER BY t.normalized',post.id):[];
return {categories,authors,postTags};
}

export function loadEditablePost(id:number){return one<PostRow>('SELECT * FROM posts WHERE id=?',id);}

