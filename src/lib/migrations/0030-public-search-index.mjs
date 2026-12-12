// Derived full-text index. Triggers use SQLite builtins only so previous images
// continue maintaining it when editing, restoring or deleting content.
export function up(db){db.exec(`
 CREATE VIRTUAL TABLE public_search_fts USING fts5(title,body,tokenize='unicode61 remove_diacritics 2');
 INSERT INTO public_search_fts(rowid,title,body) SELECT id,replace(title,'ı','i'),replace(search_text,'ı','i') FROM posts;
 CREATE TRIGGER public_search_insert AFTER INSERT ON posts BEGIN
  INSERT INTO public_search_fts(rowid,title,body) VALUES(NEW.id,replace(NEW.title,'ı','i'),replace(NEW.search_text,'ı','i'));
 END;
 CREATE TRIGGER public_search_update AFTER UPDATE OF title,search_text ON posts BEGIN
  DELETE FROM public_search_fts WHERE rowid=OLD.id;
  INSERT INTO public_search_fts(rowid,title,body) VALUES(NEW.id,replace(NEW.title,'ı','i'),replace(NEW.search_text,'ı','i'));
 END;
 CREATE TRIGGER public_search_delete AFTER DELETE ON posts BEGIN
  DELETE FROM public_search_fts WHERE rowid=OLD.id;
 END;
`);}
