export function up(db){
 db.exec(`
 CREATE TABLE partnership_requests(
  id INTEGER PRIMARY KEY,version INTEGER NOT NULL DEFAULT 1,payload TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,message_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'new',
  current_quote_id TEXT,paid_quote_id TEXT,payment_url TEXT NOT NULL DEFAULT '',payment_reference TEXT NOT NULL DEFAULT '',
  invoice_reference TEXT NOT NULL DEFAULT '',refund_reference TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
 );
 CREATE TABLE partnership_quotes(
  id TEXT PRIMARY KEY,request_id INTEGER NOT NULL REFERENCES partnership_requests(id),revision INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,title TEXT NOT NULL,scope TEXT NOT NULL,material TEXT NOT NULL,terms TEXT NOT NULL,
  net INTEGER NOT NULL CHECK(net>0),vat INTEGER NOT NULL CHECK(vat>=0),total INTEGER NOT NULL CHECK(total=net+vat),
  publish_at INTEGER NOT NULL,visible_from INTEGER NOT NULL DEFAULT 0,visible_until INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL,accepted_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE(request_id,revision),CHECK((visible_from=0 AND visible_until=0) OR (visible_from>=publish_at AND visible_until>visible_from))
 );
 CREATE INDEX partnership_quotes_request ON partnership_quotes(request_id,revision);
 CREATE TABLE partnership_events(id INTEGER PRIMARY KEY,request_id INTEGER NOT NULL REFERENCES partnership_requests(id),actor TEXT NOT NULL,action TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX partnership_events_request ON partnership_events(request_id,id);
 CREATE TABLE partnership_limits(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);
 CREATE TABLE partnership_publications(post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE RESTRICT,request_id INTEGER NOT NULL UNIQUE REFERENCES partnership_requests(id),quote_id TEXT NOT NULL REFERENCES partnership_quotes(id),brand TEXT NOT NULL);
 CREATE TRIGGER partnership_quote_immutable BEFORE UPDATE ON partnership_quotes
 WHEN OLD.id IS NOT NEW.id OR OLD.request_id IS NOT NEW.request_id OR OLD.revision IS NOT NEW.revision OR OLD.token_hash IS NOT NEW.token_hash OR OLD.title IS NOT NEW.title OR OLD.scope IS NOT NEW.scope OR OLD.material IS NOT NEW.material OR OLD.terms IS NOT NEW.terms OR OLD.net IS NOT NEW.net OR OLD.vat IS NOT NEW.vat OR OLD.total IS NOT NEW.total OR OLD.publish_at IS NOT NEW.publish_at OR OLD.visible_from IS NOT NEW.visible_from OR OLD.visible_until IS NOT NEW.visible_until OR OLD.expires_at IS NOT NEW.expires_at OR OLD.created_at IS NOT NEW.created_at OR (OLD.accepted_at<>0 AND OLD.accepted_at IS NOT NEW.accepted_at)
 BEGIN SELECT RAISE(ABORT,'Partnership quote is immutable'); END;
 CREATE TRIGGER partnership_publish_guard BEFORE UPDATE OF status ON posts
 WHEN NEW.status='published' AND OLD.status<>'published' AND EXISTS(SELECT 1 FROM partnership_publications WHERE post_id=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM partnership_publications p JOIN partnership_requests r ON r.id=p.request_id JOIN partnership_quotes q ON q.id=p.quote_id WHERE p.post_id=NEW.id AND r.current_quote_id=q.id AND r.paid_quote_id=q.id AND q.accepted_at>0 AND r.status IN ('paid','completed') AND q.publish_at<=unixepoch())
 BEGIN SELECT RAISE(ABORT,'Sponsorlu yayın için güncel teklif, doğrulanmış ödeme ve yayın tarihi gereklidir.'); END;
 `);
}
