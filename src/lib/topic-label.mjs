/** Public labels only: preserve stored names, normalized slugs and brand spelling. */
const labels = new Map([
 ['teknikdestek', 'Teknik Destek'],
 ['oyunrehberi', 'Oyun Rehberi'],
 ['knightonline', 'Knight Online'],
 ['minecraft', 'Minecraft'],
]);
export function topicLabel(name) {
 const clean = String(name || '').replace(/^#+/, '').trim();
 return labels.get(clean.toLocaleLowerCase('tr').replace(/\s+/g, '')) || clean;
}
