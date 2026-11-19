// Render-time Turkish wording for the extra IGDB profile fields. Source metadata is never rewritten.
import type {GameMetadata} from './game-card-presentation';
import {localizedPlatform} from './game-card-presentation';
export interface TimeToBeat {main:number;extras:number;complete:number;count:number}
export interface ProfileMetadata extends GameMetadata {
  summary?: string; storyline?: string; artworks?: string[]; galleryArtworks?: string[]; screenshots?: string[]; videos?: {id: string; name: string}[];
  releaseDates?: {date: number; platform: string; region: string; status: string}[];
  multiplayerLimits?: {platform:string;online:number;onlineCoop:number;localCoop:number}[];
  engines?: string[]; franchises?: string[]; perspectives?: string[];
}
const perspectives: Record<string,string> = {
  'First person': 'Birinci şahıs', 'Third person': 'Üçüncü şahıs', 'Bird view / Isometric': 'Kuşbakışı / İzometrik',
  'Side view': 'Yandan görünüm', Text: 'Metin tabanlı', Auditory: 'İşitsel', 'Virtual Reality': 'Sanal gerçeklik',
};
const regions: Record<string,string> = {
  europe: 'Avrupa', north_america: 'Kuzey Amerika', australia: 'Avustralya', new_zealand: 'Yeni Zelanda',
  japan: 'Japonya', china: 'Çin', asia: 'Asya', worldwide: 'Dünya geneli', korea: 'Güney Kore', brazil: 'Brezilya',
};
const date = (seconds: number) => new Intl.DateTimeFormat('tr-TR', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(seconds * 1000));
export function profileFacts(metadata: ProfileMetadata) {
  const view = [...new Set((metadata.perspectives || []).map(x => Object.hasOwn(perspectives,x)?perspectives[x]:x))].join(' · ');
  return [
    {label: 'Seri', value: (metadata.franchises || []).join(' · '), icon: 'tag'},
    {label: 'Bakış açısı', value: view, icon: 'users'},
    {label: 'Oyun motoru', value: (metadata.engines || []).join(' · '), icon: 'laptop'},
  ].filter(x => x.value);
}
// Platform-by-platform release list; the earliest entry decides whether the game is still upcoming.
export function releaseTimeline(metadata: ProfileMetadata, now = Date.now() / 1000) {
  const rows = (metadata.releaseDates || []).filter(x => Number.isFinite(x.date));
  const seen = new Set<string>();
  const list = rows.filter(x => { const key = x.platform + '|' + x.date; if (seen.has(key)) return false; seen.add(key); return true; })
    .map(x => ({platform: localizedPlatform(x.platform) || 'Platform belirtilmemiş', date: date(x.date), timestamp:x.date, region: Object.hasOwn(regions,x.region)?regions[x.region]:x.region, upcoming: x.date > now}));
  const first = rows.length ? Math.min(...rows.map(x => x.date)) : (typeof metadata.firstReleaseDate === 'number' ? metadata.firstReleaseDate : 0);
  return {list, upcoming: !!first && first > now, firstDate: first ? date(first) : ''};
}
export const money = (kurus: number) => new Intl.NumberFormat('tr-TR', {style: 'currency', currency: 'TRY'}).format(kurus / 100);
export const youtubeThumb = (id: string, quality = 'hqdefault') => `https://i.ytimg.com/vi/${id}/${quality}.jpg`;
export const igdbImage = (id: string, size: string) => `https://images.igdb.com/igdb/image/upload/${size}/${id}.jpg`;
