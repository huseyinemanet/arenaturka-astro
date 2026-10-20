import {readFile} from 'node:fs/promises';

export function resourceState(usedPercent) {
  return usedPercent >= 95 ? 'error' : usedPercent >= 85 ? 'warning' : 'ok';
}
export function parseHostStatus(raw, now = Date.now()) {
  const data = JSON.parse(raw);
  if(data.schema !== 1 || !Array.isArray(data.checks)) throw new Error('Invalid status');
  for(const [resource, freeKey] of [['disk','free'],['memory','available']]) {
    const value = data[resource];
    if(!value || !Number.isFinite(value.total) || value.total <= 0 || !Number.isFinite(value[freeKey]) || value[freeKey] < 0 || value[freeKey] > value.total) throw new Error('Invalid resource');
  }
  if(!Number.isFinite(data.disk.used) || data.disk.used < 0 || data.disk.used > data.disk.total) throw new Error('Invalid disk');
  const time = Date.parse(data.collectedAt);
  if(!Number.isFinite(time)) throw new Error('Invalid timestamp');
  return {...data, stale: now - time > 180000 || time - now > 60000};
}
export async function readHostStatus(dataDir) {
  try {return parseHostStatus(await readFile(`${dataDir}/technical-status.json`,'utf8'));}
  catch {return null;}
}
export const formatGB = value => new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(value / 1e9) + ' GB';
export const stateLabels = {ok:'Sağlıklı',warning:'Dikkat',error:'Sorun var',unknown:'Doğrulanamadı'};
export function overallState(states) {
  if(states.includes('error')) return 'error';
  if(states.includes('warning')) return 'warning';
  if(states.includes('unknown')) return 'unknown';
  return states.length ? 'ok' : 'unknown';
}
