import {normalize} from './detection.mjs';
export const IGDB_FIELDS='id,name,url,alternative_names.name,cover.image_id,genres.name,platforms.abbreviation,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,age_ratings.organization.name,age_ratings.rating_category.rating,game_type.type';
export function decodeGame(row){
 if(!Number.isSafeInteger(row?.id)||!row.name||!/^https:\/\/(www\.)?igdb\.com\/games\//.test(row.url||''))throw new Error('invalid-provider-data');
 return {id:row.id,name:row.name,url:row.url,aliases:(row.alternative_names||[]).map(a=>a.name).filter(Boolean),coverId:/^[a-zA-Z0-9_]+$/.test(row.cover?.image_id||'')?row.cover.image_id:'',metadata:{genres:(row.genres||[]).map(g=>g.name),platforms:(row.platforms||[]).map(p=>p.abbreviation||p.name),developers:(row.involved_companies||[]).filter(c=>c.developer).map(c=>c.company?.name).filter(Boolean),publishers:(row.involved_companies||[]).filter(c=>c.publisher).map(c=>c.company?.name).filter(Boolean),ratings:(row.age_ratings||[]).filter(a=>a.organization?.name&&a.rating_category?.rating).map(a=>({organization:a.organization.name,rating:a.rating_category.rating})),type:row.game_type?.type||''}};
}
export function selectExact(rows,query){const n=normalize(query);const matches=rows.filter(row=>[row.name,...(row.alternative_names||[]).map(a=>a.name)].some(name=>normalize(name)===n));return matches.length===1?decodeGame(matches[0]):null;}
export function createIGDB({clientId=process.env.IGDB_CLIENT_ID,clientSecret=process.env.IGDB_CLIENT_SECRET,fetcher=fetch,clock=Date.now,onRequest=(_status)=>{}}={}){
 let token='',expires=0;
 async function request(url,options){let status=0;try{const response=await fetcher(url,{...options,signal:AbortSignal.timeout(4000)});status=response.status;if(!response.ok)throw Object.assign(new Error(status===401||status===403?'igdb-auth':'igdb-http'),{status,retryAfter:Number(response.headers.get('retry-after')||0)});return await response.json();}finally{onRequest(status);}}
 return {configured:!!clientId&&!!clientSecret,async games(query){
 if(!clientId||!clientSecret)throw Object.assign(new Error('igdb-unconfigured'),{status:401});
 // Token acquisition occupies its own worker cycle, preserving the persisted rate gate.
 if(!token||expires<=clock()){const data=await request('https://id.twitch.tv/oauth2/token',{method:'POST',body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'client_credentials'})});if(!data.access_token)throw new Error('igdb-auth');token=data.access_token;expires=clock()+Math.max(0,Number(data.expires_in)-60)*1000;return {tokenReady:true};}
 try{return await request('https://api.igdb.com/v4/games',{method:'POST',headers:{'Client-ID':clientId,Authorization:`Bearer ${token}`,'Content-Type':'text/plain'},body:`fields ${IGDB_FIELDS}; ${typeof query==='number'?`where id = ${query};`:`search ${JSON.stringify(String(query).slice(0,120))};`} limit 20;`});}catch(error){if(error.status===401){token='';expires=0;}throw error;}
 }};
}
