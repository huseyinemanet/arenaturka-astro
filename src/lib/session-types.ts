export type MemberSession = {
 token_hash: string; member_id: number; csrf: string; expires_at: number;
 identity_version: number; display_name: string; email: string; login: string; role: string; source_active: number;
};

export type LegacyAdminSession = {
 token_hash: string; admin_id: number; csrf: string; expires_at: number; username: string;
};

export type MemberAdminSession = Pick<MemberSession, 'token_hash' | 'member_id' | 'csrf' | 'expires_at'> & {
 auth_kind: 'member'; username: string; role: string;
};

export type NewsroomAdminSession = {
 token_hash: string; csrf: string; expires_at: number; auth_kind: 'newsroom'; username: string;
};

export type AdminSession = LegacyAdminSession | MemberAdminSession | NewsroomAdminSession;
