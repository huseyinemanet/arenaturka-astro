// Translate controlled IGDB vocabulary at render time; preserve source metadata.
const genres: Record<string, string> = {
  'Point-and-click': 'İşaretle ve tıkla', Fighting: 'Dövüş', Shooter: 'Nişancı',
  Music: 'Müzik', Platform: 'Platform', Puzzle: 'Bulmaca', Racing: 'Yarış',
  'Real Time Strategy (RTS)': 'Gerçek zamanlı strateji',
  'Role-playing (RPG)': 'Rol yapma', Simulator: 'Simülasyon', Sport: 'Spor',
  Strategy: 'Strateji', 'Turn-based strategy (TBS)': 'Sıra tabanlı strateji',
  Tactical: 'Taktik', 'Hack and slash/Beat em up': 'Aksiyon ve dövüş',
  'Quiz/Trivia': 'Bilgi yarışması', Adventure: 'Macera', Indie: 'Bağımsız',
  Arcade: 'Arcade', 'Visual Novel': 'Görsel roman', 'Card & Board Game': 'Kart ve masa oyunu',
  MOBA: 'Çok oyunculu çevrimiçi savaş arenası', Pinball: 'Pinbol',
};
export function localizedGenres(values: string[] = []) {
  return [...new Set(values.map(value => genres[value]).filter(Boolean))];
}
export function localizedPlatform(value: string) {
  return ({ 'PC (Microsoft Windows)': 'PC (Windows)', 'Series X|S': 'Xbox Series X|S',
    'Xbox Series X|S': 'Xbox Series X|S', 'PS5': 'PlayStation 5',
    'PS4': 'PlayStation 4' } as Record<string, string>)[value] || value;
}
