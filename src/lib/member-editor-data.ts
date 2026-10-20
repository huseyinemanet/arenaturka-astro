import {all} from './db.mjs';
import type {MemberRow} from './db-types';
// Initialize credential tables without exposing credential or session secrets to the browser.
import './member-credentials.mjs';

export type MemberEditorRecord=MemberRow & {
 google_linked:number; password_enabled:number; active_sessions:number;
 pending_actions:number; group_name:string|null;
};
export function memberEditorRecords(ids:number[],now=Math.floor(Date.now()/1000)){
 if(!ids.length)return [];
 return all<MemberEditorRecord>(`SELECT m.id,m.login,m.display_name,m.email,m.registered_at,m.role,m.source_active,m.assigned_group_id,
 (SELECT name FROM member_groups WHERE id=m.assigned_group_id) group_name,
 EXISTS(SELECT 1 FROM google_accounts WHERE member_id=m.id) google_linked,
 EXISTS(SELECT 1 FROM member_credentials WHERE member_id=m.id AND verified_email=lower(m.email)) password_enabled,
 (SELECT COUNT(*) FROM member_sessions WHERE member_id=m.id AND (expires_at=0 OR expires_at>?)) active_sessions,
 (SELECT COUNT(*) FROM member_account_actions WHERE member_id=m.id AND expires_at>?) pending_actions
 FROM members m WHERE m.id IN (${ids.map(()=>'?').join(',')})`,now,now,...ids);
}
