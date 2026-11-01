// Escape user text without changing case or locale normalization.
export function containsPattern(value){return '%'+String(value).replace(/[!%_]/g,'!$&')+'%';}
