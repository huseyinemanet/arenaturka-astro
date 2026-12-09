import {genres,modes,themes} from './games/taxonomy.mjs';

// Translate controlled IGDB vocabulary at render time; preserve source metadata.
export function localizedGenres(values: string[] = []) {
  return [...new Set(values.map(value => Object.hasOwn(genres,value)?genres[value]:value).filter(Boolean))];
}
export function localizedPlatform(value: string) {
  const platforms: Record<string, string> = { 'PC (Microsoft Windows)': 'PC (Windows)', 'Series X|S': 'Xbox Series X|S',
    'Xbox Series X|S': 'Xbox Series X|S', 'PS5': 'PlayStation 5',
    'PS4': 'PlayStation 4' };
  return Object.hasOwn(platforms,value)?platforms[value]:value;
}

export interface GameMetadata {
  catalogSource?: string; identityNote?: string;
  developers?: string[]; publishers?: string[]; genres?: string[]; platforms?: string[];
  ratings?: { organization: string; rating: string }[];
  firstReleaseDate?: number; gameModes?: string[]; themes?: string[];
  turkishSupport?: string[]; websites?: string[];
  userScore?: {value: number; count: number}; criticScore?: {value: number; count: number};
}
export function gameDetails(metadata: GameMetadata) {
  const translate = (values: string[] = [], dictionary: Record<string,string>) => [...new Set(values.map(x=>Object.hasOwn(dictionary,x)?dictionary[x]:x).filter(Boolean))].join(' · ');
  const date = typeof metadata.firstReleaseDate === 'number' ? new Date(metadata.firstReleaseDate * 1000) : null;
  const release = date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date) : '';
  return [
    {label:'İlk çıkış',value:release},
    {label:'Tür',value:localizedGenres(metadata.genres).join(' · ')},
    {label:'Tema',value:translate(metadata.themes,themes)},
    {label:'Oyun modu',value:translate(metadata.gameModes,modes)},
    {label:'Platform',value:(metadata.platforms||[]).map(localizedPlatform).join(' · ')},
    {label:'Türkçe desteği',value:translate(metadata.turkishSupport,{'Interface':'Arayüz','Subtitles':'Altyazı','Audio':'Seslendirme'}) || 'Doğrulanmış bilgi yok'},
  ].filter(x=>x.value);
}
// Provider links are untrusted. Only product URLs on known stores become actions.
export function storeLinks(urls: string[] = []) {
  const result: {name: string; url: string}[] = [];
  for (const raw of urls) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
      const host = url.hostname.toLowerCase();
      const name = host === 'store.steampowered.com' && /^\/app\/\d+(?:\/|$)/.test(url.pathname) ? 'Steam'
        : host === 'store.playstation.com' && /\/(?:product|concept)\//.test(url.pathname) ? 'PlayStation Store'
        : (host === 'www.xbox.com' || host === 'xbox.com') && /\/games\/store\//.test(url.pathname) ? 'Xbox'
        : (host === 'store.epicgames.com') && /\/p\//.test(url.pathname) ? 'Epic Games'
        : '';
      if (name && !result.some(x=>x.name===name)) result.push({name,url:url.href});
    } catch { /* Omit malformed provider URLs. */ }
  }
  return result;
}
export function gameCompanies(metadata: GameMetadata) {
  const developers=[...new Set(metadata.developers||[])], publishers=[...new Set(metadata.publishers||[])];
  if(developers.length && developers.length===publishers.length && developers.every(x=>publishers.includes(x))) return [{label:'Geliştirici / Yayıncı',value:developers.join(', ')}];
  return [{label:'Geliştirici',value:developers.join(', ')},{label:'Yayıncı',value:publishers.join(', ')}].filter(x=>x.value);
}

export const storeLogos:Record<string,string>={'Steam':'steam','Xbox':'xbox','PlayStation Store':'playstation','Epic Games':'epicgames'};
