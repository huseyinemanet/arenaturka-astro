import {validIGDBBackdrop} from './profile-images.mjs';
import {validCover} from '../asset-identity.mjs';

const dateText = value => new Date(value * 1000).toISOString().slice(0, 10);
function date(value) {
 const timestamp = Date.parse(value + 'T00:00:00Z');
 if (!Number.isFinite(timestamp) || dateText(timestamp / 1000) !== value) throw new Error();
 return timestamp / 1000;
}

const text = (label, max = 200, multiline = false) => ({
 label, multiline, parse(value) { if (value.length > max) throw new Error(); return value; },
});
const list = (label, parseItem = value => value, formatItem = String, hint = 'Her satıra bir değer yaz.') => ({
 label, multiline: true, hint,
 parse(value) {
  const lines = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 50 || lines.some(line => line.length > 2048)) throw new Error();
  return lines.map(parseItem);
 },
 format: value => value.map(formatItem).join('\n'),
});
const parts = value => value.split('|').map(part => part.trim());
const image = (label, validIGDB=(_value)=>false) => ({
 label, hint: 'Medya kütüphanesi yolu veya Cloudinary bağlantısı.',
 parse(value) { if (!validCover(value) && !validIGDB(value)) throw new Error(); return value; },
});
const score = label => ({
 label, hint: 'Puan | Oy sayısı (ör. 82 | 140).',
 parse(input) {
  const [value, count, ...extra] = parts(input);
  if (extra.length || !/^\d+$/.test(value) || !/^\d+$/.test(count ?? '') || Number(value) > 100 || !Number.isSafeInteger(Number(count))) throw new Error();
  return {value: Number(value), count: Number(count)};
 },
 format: value => value.value + ' | ' + value.count,
});

export const editorialFields = {
 name: text('Oyun adı'),
 summary: text('Oyun açıklaması', 8000, true),
 storyline: text('Hikaye', 8000, true),
 note: text('ArenaTurka notu', 1000, true),
 cover: image('Kapak görseli', value=>/^https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_cover_big\/[A-Za-z0-9_]+\.jpg$/.test(value)),
 hero: image('Başlık arka planı',validIGDBBackdrop),
};

export const priceField = {
 label: 'Steam fiyatı (TL)',
 hint: 'Ör. 499,90 veya Ücretsiz. Fiyatı gizlemek için — yaz.',
 parse(value) {
  if (value === '—') return null;
  if (value.toLocaleLowerCase('tr') === 'ücretsiz') return {free:true,discount:0};
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(value)) throw new Error();
  const final = Math.round(Number(value.replace(',', '.')) * 100);
  return {free:final===0,final,discount:0};
 },
 format: value => value.free ? 'Ücretsiz' : (value.final / 100).toFixed(2).replace('.', ','),
};

export const metadataFields = {
 developers: list('Geliştiriciler'),
 publishers: list('Yayıncılar'),
 genres: list('Türler'),
 platforms: list('Platformlar'),
 themes: list('Temalar'),
 gameModes: list('Oyun modları'),
 turkishSupport: list('Türkçe desteği', value => {
  const known={Arayüz:'Interface',Altyazı:'Subtitles',Seslendirme:'Audio'};
  const support=Object.hasOwn(known,value)?known[value]:value;
  if (!['Interface', 'Subtitles', 'Audio'].includes(support)) throw new Error();
  return support;
 }, value=>({Interface:'Arayüz',Subtitles:'Altyazı',Audio:'Seslendirme'})[value]||value, 'Her satıra bir seçenek yaz.'),
 ratings: list('Yaş sınırları', line => {
  const [organization, rating, ...extra] = parts(line);
  if (extra.length || !['PEGI', 'ESRB'].includes(organization) || !rating) throw new Error();
  return {organization, rating};
 }, row => row.organization + ' | ' + row.rating, 'Kurum | Derece (ör. PEGI | 18).'),
 firstReleaseDate: {label: 'İlk çıkış tarihi', hint: 'YYYY-AA-GG', parse: date, format: dateText},
 releaseDates: list('Platform bazında çıkış tarihleri', line => {
  const [day, platform, region = '', ...extra] = parts(line);
  if (extra.length || !platform) throw new Error();
  return {date: date(day), platform, region, status: ''};
 }, row => [dateText(row.date), row.platform, row.region].join(' | '), 'YYYY-AA-GG | Platform | Bölge kodu (ör. worldwide).'),
 franchises: list('Seriler'),
 perspectives: list('Bakış açıları'),
 engines: list('Oyun motorları'),
 websites: list('Mağaza bağlantıları', value => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error();
  return url.href;
 }, String, 'Steam, Xbox, PlayStation Store veya Epic Games ürün bağlantıları.'),
 userScore: score('IGDB oyuncu puanı'),
 criticScore: score('Eleştirmen puanı'),
 videos: list('Fragmanlar', line => {
  const [link, name = '', ...extra] = parts(line);
  let id=link;
  if (link.startsWith('https://')) {
   const url=new URL(link);
   if(url.hostname==='youtu.be')id=url.pathname.slice(1);
   else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname))id=url.searchParams.get('v')||/^\/(?:shorts|embed)\/([^/]+)$/.exec(url.pathname)?.[1]||'';
  }
  if (extra.length || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error();
  return {id, name};
 }, row => row.id + ' | ' + row.name, 'YouTube video kimliği | Fragman adı. Sayfada ilk fragman oynatılır.'),
 screenshots: list('Ekran görüntüleri', value => {
  if (validIGDBBackdrop(value)) return value.slice(value.lastIndexOf('/')+1,-4);
  if (!/^[A-Za-z0-9_]{3,40}$/.test(value) && !validCover(value)) throw new Error();
  return value;
 }, String, 'IGDB görsel kimliği, medya kütüphanesi yolu veya Cloudinary bağlantısı.'),
};

export function formatProfileField(field, value) {
 return value === undefined || value === null ? '' : (Array.isArray(value) && !value.length ? '—' : field.format?.(value) ?? String(value));
}

export function parseProfileFields(form, fields) {
 const values = {};
 for (const [key, field] of Object.entries(fields)) {
  const input = String(form.get(key) || '').trim();
  if (!input) continue;
  try {
   values[key] = input === '—' && Object.hasOwn(metadataFields, key)
    ? (['firstReleaseDate', 'userScore', 'criticScore'].includes(key) ? null : [])
    : field.parse(input);
  } catch {
   throw new Error(field.label + ' alanının biçimini kontrol edin.');
  }
 }
 return values;
}
