export function up(db){
 db.exec(`CREATE TABLE partnership_payments(
 id TEXT PRIMARY KEY,request_id INTEGER NOT NULL REFERENCES partnership_requests(id),
 quote_id TEXT NOT NULL REFERENCES partnership_quotes(id),amount INTEGER NOT NULL CHECK(amount>0),
 environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
 state TEXT NOT NULL DEFAULT 'initializing',token_hash TEXT UNIQUE,encrypted_session TEXT NOT NULL DEFAULT '',
 payment_id TEXT UNIQUE,transaction_id TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL DEFAULT 0,
 checked_at INTEGER NOT NULL DEFAULT 0,lease_until INTEGER NOT NULL DEFAULT 0,error_code TEXT NOT NULL DEFAULT ''
 );
 CREATE INDEX partnership_payments_due ON partnership_payments(state,checked_at);
 CREATE UNIQUE INDEX partnership_payment_active ON partnership_payments(quote_id) WHERE state NOT IN ('failed');
 CREATE TRIGGER partnership_payment_guard BEFORE UPDATE ON partnership_requests
 WHEN EXISTS(SELECT 1 FROM partnership_payments WHERE request_id=OLD.id AND state IN ('initializing','ready','review','uncertain'))
 AND (NEW.current_quote_id IS NOT OLD.current_quote_id OR NEW.payment_url IS NOT OLD.payment_url OR NEW.paid_quote_id IS NOT OLD.paid_quote_id)
 BEGIN SELECT RAISE(ABORT,'iyzico odemesi sonuclanmadan teklif veya tahsilat degistirilemez'); END;`);
}
