import { config, label, today, shift } from './releases.mjs';
export function notices(db, now) {
  const date = today(now),
    mail = config(db).mail;
  const rows = db
    .prepare(
      `WITH due AS (
 SELECT f.member_id,r.id,r.period,r.platform,r.revision,g.name,
 COALESCE(p.events,'change,week,day,launch') events,p.email,h.event title,
 r.updated>f.created AND h.event<>'Düzenleme' AND r.updated>? changed,r.state
 FROM game_follows f JOIN games g ON g.id=f.game_id JOIN game_releases r ON r.game_id=f.game_id
 JOIN game_release_history h ON h.id=(SELECT MAX(id) FROM game_release_history WHERE release_id=r.id)
 LEFT JOIN game_release_reminders p ON p.member_id=f.member_id
 WHERE r.hidden=0 AND (p.platform IS NULL OR p.platform='' OR p.platform=r.platform)
 ), candidates AS (
 SELECT *,CASE WHEN state='released' THEN 'launch' ELSE 'change' END event FROM due WHERE changed
 UNION ALL SELECT *,CASE WHEN period=? THEN 'week' ELSE 'day' END FROM due
 WHERE period IN (?,?) AND state NOT IN ('released','canceled'))
 SELECT * FROM candidates c WHERE instr(events,event)>0 AND NOT EXISTS(
 SELECT 1 FROM game_notifications n WHERE n.release_id=c.id AND n.member_id=c.member_id AND n.revision=c.revision AND n.event=c.event)
 LIMIT 100`,
    )
    .all(now - 86400000, shift(date, 7), shift(date, 7), shift(date, 1));
  const insert = db.prepare(
    'INSERT OR IGNORE INTO game_notifications(member_id,release_id,event,revision,created,message,mail_at) VALUES(?,?,?,?,?,?,?)',
  );
  for (const r of rows) {
    if (!r.event || !r.events.split(',').includes(r.event)) continue;
    const title = { week: '7 gün kaldı', day: 'Yarın çıkıyor', launch: 'Yayınlandı', change: r.title }[r.event];
    insert.run(
      r.member_id,
      r.id,
      r.event,
      r.revision,
      now,
      r.name + ' · ' + r.platform + ' — ' + title + ' · ' + label(r.period),
      r.email && mail ? now : 0,
    );
  }
  db.prepare('UPDATE game_release_sync SET tick=?').run(now + 60000);
}
export async function deliverNotice(db, send, signal, now = Date.now()) {
  if (!config(db).mail || !config(db).visible) return false;
  const row = db
    .prepare(
      `SELECT n.*,m.email FROM game_notifications n JOIN members m ON m.id=n.member_id
 JOIN game_release_reminders p ON p.member_id=m.id JOIN game_releases r ON r.id=n.release_id
 JOIN game_follows f ON f.member_id=m.id AND f.game_id=r.game_id
 WHERE p.email=1 AND instr(p.events,n.event)>0 AND m.source_active=1 AND m.email<>'' AND (p.platform='' OR p.platform=r.platform)
 AND r.hidden=0 AND n.revision=r.revision AND n.mail_at BETWEEN 1 AND ? AND n.created>? AND attempts<4 ORDER BY n.id LIMIT 1`,
    )
    .get(now, now - 86400000);
  if (
    !row ||
    !db
      .prepare('UPDATE game_notifications SET mail_at=?,attempts=attempts+1 WHERE id=? AND mail_at=?')
      .run(now + 120000, row.id, row.mail_at).changes
  )
    return false;
  try {
    await send(
      {
        to: row.email,
        subject: 'ArenaTurka oyun takvimi',
        text:
          row.message +
          '\n\nTakvim ve e-posta tercihlerini yönet veya abonelikten çık\nhttps://arenaturka.com/hesabim/takvim#tercihler',
      },
      { signal, messageId: '<calendar-' + row.id + '@arenaturka.com>' },
    );
    db.prepare('UPDATE game_notifications SET mail_at=0 WHERE id=?').run(row.id);
  } catch {
    db.prepare('UPDATE game_notifications SET mail_at=? WHERE id=?').run(now + 300000 * 2 ** row.attempts, row.id);
  }
  return true;
}
