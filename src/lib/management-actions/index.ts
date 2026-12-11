import {actionAllowed,permissionDenied,canDeleteContent,OWNER_MEMBER_ID} from '../roles.mjs';
import {emojisAction} from './emojis';
import {commentsAction} from './comments';
import {revisionsAction} from './revisions';
import {membersAction} from './members';
import {taxonomyAction} from './taxonomy';
import {pollsAction} from './polls';
import {pagesAction} from './pages';
import {albumsAction} from './albums';
import {mediaAction} from './media';
import {deletionsAction} from './deletions';
import {contentAction} from './content';
import {sessionAction} from './session';
import {settingsAction} from './settings';
import {gamesAction} from './games';
import type {ManagementActionInput} from './types';

// Explicit ownership keeps unknown actions on the existing 400 response path.
export const managementActions = {
 'inline-edit-post': contentAction,
 'save-game-profile': gamesAction,
 'delete-game': gamesAction,
 'save-emoji': emojisAction,
 'delete-emoji': emojisAction,
 'reorder-emojis': emojisAction,
 'update-member': membersAction,
 'create-member': membersAction,
 'save-member-group': membersAction,
 'delete-member-group': membersAction,
 'assign-member-group': membersAction,
 'reorder-categories': taxonomyAction,
 'save-tag': taxonomyAction,
 'delete-tag': taxonomyAction,
 'delete-tags': taxonomyAction,
 'save-category': taxonomyAction,
 'save-poll': pollsAction,
 'copy-poll': pollsAction,
 'close-poll': pollsAction,
 'reopen-poll': pollsAction,
 'trash-poll': pollsAction,
 'restore-poll': pollsAction,
 'delete-poll': pollsAction,
 'reorder-pages': pagesAction,
 'save-page': pagesAction,
 'set-page-footer': pagesAction,
 'trash-page': pagesAction,
 'restore-page': pagesAction,
 'delete-page': pagesAction,
 'save-album': albumsAction,
 'delete-album': albumsAction,
 'save-media': mediaAction,
 'restore-media-revision': mediaAction,
 'rollback-media-propagation': mediaAction,
 'upload-media': mediaAction,
 'delete-category': deletionsAction,
 'delete-media': deletionsAction,
 'delete-comment': commentsAction,
 'delete-post': deletionsAction,
 'delete-member': deletionsAction,
 'delete-errors': deletionsAction,
 'restore-content-revision': revisionsAction,
 'save-post': contentAction,
 'publish-post': contentAction,
 'archive-post': contentAction,
 'restore-post': contentAction,
 'moderate-comment': commentsAction,
 'bulk-comments': commentsAction,
 'comment-note': commentsAction,
 'resolve-comment-reports': commentsAction,
 'logout': sessionAction,
 'retry-member-mail': sessionAction,
 'retry-contact-mail': sessionAction,
 'save-settings': settingsAction,
} satisfies Record<string,(input:ManagementActionInput)=>Promise<Response | undefined>>;

export async function dispatchManagementAction(input:ManagementActionInput):Promise<Response>{
 if(!actionAllowed(input.admin,input.action))return permissionDenied();
 if(!canDeleteContent(input.admin)){
  if(['moderate-comment','bulk-comments'].includes(input.action)&&input.form.get('status')==='trash')return permissionDenied();
  if(['update-member','delete-member'].includes(input.action)&&Number(input.form.get('id'))===OWNER_MEMBER_ID)return permissionDenied();
 }
 const handler=Object.hasOwn(managementActions,input.action)?managementActions[input.action]:undefined;
 return (handler?await handler(input):undefined) || new Response('Geçersiz işlem',{status:400});
}
