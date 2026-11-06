import {readFile} from 'node:fs/promises';

export function resourceState(usedPercent) {
  return usedPercent >= 95 ? 'error' : usedPercent >= 85 ? 'warning' : 'ok';
}
// Optional host CPU sample; an invalid or missing value only hides the card.
const percentValue = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
export function cpuStatus(value) {
  if(!value || typeof value !== 'object') return null;
  const result = {percent:percentValue(value.percent),average1h:percentValue(value.average1h),peak1h:percentValue(value.peak1h),
    average24h:percentValue(value.average24h),peak24h:percentValue(value.peak24h),samples:Number.isInteger(value.samples) && value.samples >= 0 ? value.samples : 0};
  return result.percent === null && result.average24h === null ? null : result;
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
  return {...data, cpu: cpuStatus(data.cpu), stale: now - time > 180000 || time - now > 60000};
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

// Never label legacy Mac-export metadata as a verified Google Drive backup.
export function driveBackupStatus(host) {
  const unknown={provider:'google-drive',state:'unknown',detail:'Güncel Google Drive ölçümü bekleniyor',createdAt:null,retained:null,integrityAt:null,restoreAt:null,checkedAt:null,scheduled:false};
  const value=host?.backup;
  if(!host || host.stale || value?.provider!=='google-drive')return unknown;
  const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
  const retained=Number.isInteger(value.retained)&&value.retained>=0?value.retained:null;
  const result={...unknown,state:['ok','warning','error','unknown'].includes(value.state)?value.state:'unknown',
    detail:typeof value.detail==='string'?value.detail:unknown.detail,createdAt:date(value.createdAt),retained,
    integrityAt:date(value.integrityAt),restoreAt:date(value.restoreAt),checkedAt:date(value.checkedAt),scheduled:value.scheduled===true};
  if(result.state==='ok'&&(!result.createdAt||!result.checkedAt||!result.integrityAt||!result.restoreAt||!result.scheduled||!retained))return {...result,state:'unknown',detail:unknown.detail};
  return result;
}
