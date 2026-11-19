const imageId=/^[A-Za-z0-9_]{3,40}$/;
export const validIGDBBackdrop=value=>/^https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_1080p\/[A-Za-z0-9_]{3,40}\.jpg$/.test(value);
export function profileBackgrounds(metadata,coverId){
 return [...new Set([...(metadata.artworks||[]),...(metadata.screenshots||[])])]
  .filter(id=>typeof id==='string'&&imageId.test(id)&&id!==coverId).slice(0,12)
  .map(id=>'https://images.igdb.com/igdb/image/upload/t_1080p/'+id+'.jpg');
}
