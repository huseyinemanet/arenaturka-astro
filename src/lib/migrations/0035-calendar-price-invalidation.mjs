// Calendar rows read only $.free from price records. Retry/refresh timestamps,
// currency and paid amounts must not force a full calendar scan on the web loop.
export function up(db) {
  const free = side => `json_extract(CASE WHEN json_valid(${side}.value) THEN ${side}.value ELSE '{}' END,'$.free')`;
  for (const event of ['INSERT','UPDATE','DELETE']) {
    db.exec(`DROP TRIGGER projection_calendar_settings_${event}`);
    const side = event === 'DELETE' ? 'OLD' : 'NEW';
    const condition = event === 'UPDATE'
      ? `((OLD.key GLOB 'game_profile:*' OR NEW.key GLOB 'game_profile:*') AND (OLD.key IS NOT NEW.key OR OLD.value IS NOT NEW.value))
         OR ((OLD.key GLOB 'game_price:*' OR NEW.key GLOB 'game_price:*') AND (OLD.key IS NOT NEW.key OR ${free('OLD')} IS NOT ${free('NEW')}))`
      : `${side}.key GLOB 'game_profile:*' OR (${side}.key GLOB 'game_price:*' AND ${free(side)} IS NOT NULL)`;
    db.exec(`CREATE TRIGGER projection_calendar_settings_${event} AFTER ${event} ON settings WHEN ${condition}
      BEGIN UPDATE game_projection_revision SET revision=revision+1 WHERE domain='calendar'; END;`);
  }
}
