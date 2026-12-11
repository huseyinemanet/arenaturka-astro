export function up(db){
 db.exec(`
 CREATE TABLE post_review_requests(post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,submitted_at INTEGER NOT NULL);
 CREATE TRIGGER post_review_changed AFTER UPDATE ON posts BEGIN DELETE FROM post_review_requests WHERE post_id=NEW.id; END;
 CREATE TRIGGER member_last_admin_update BEFORE UPDATE OF role,source_active ON members
 WHEN OLD.role='admin' AND OLD.source_active=1 AND (NEW.role!='admin' OR NEW.source_active!=1) AND (SELECT COUNT(*) FROM members WHERE role='admin' AND source_active=1)=1
 BEGIN SELECT RAISE(ABORT,'LAST_ACTIVE_ADMIN'); END;
 CREATE TRIGGER member_last_admin_delete BEFORE DELETE ON members
 WHEN OLD.role='admin' AND OLD.source_active=1 AND (SELECT COUNT(*) FROM members WHERE role='admin' AND source_active=1)=1
 BEGIN SELECT RAISE(ABORT,'LAST_ACTIVE_ADMIN'); END;
 `);
}
