// Shared by all writers, including workers and older images after rollback.
export function up(db){
 db.exec(`CREATE TABLE game_search_revision(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
 INSERT INTO game_search_revision VALUES(1,0);`);
 for(const [table,fields] of [
  ['games',['id','igdb_id','name','cover_id','metadata']],
  ['game_aliases',['game_id','name']],
  ['settings',['key','value']]
 ]){
  for(const event of ['INSERT','UPDATE','DELETE']){
   const conditions=[];
   if(table==='settings'){
    const sides=event==='UPDATE'?['OLD','NEW']:[event==='DELETE'?'OLD':'NEW'];
    conditions.push(sides.map(side=>side+".key GLOB 'game_profile:*'").join(' OR '));
   }
   if(event==='UPDATE')conditions.push(fields.map(field=>'OLD.'+field+' IS NOT NEW.'+field).join(' OR '));
   const when=conditions.length?'WHEN ('+conditions.join(') AND (')+')':'';
   db.exec(`CREATE TRIGGER game_search_${table}_${event} AFTER ${event} ON ${table} ${when}
    BEGIN UPDATE game_search_revision SET revision=revision+1 WHERE id=1; END;`);
  }
 }
}
