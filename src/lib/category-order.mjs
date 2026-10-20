import {db,all,one,run} from './db.mjs';

// Keep ordering metadata separate so existing category IDs and content stay intact.
db.exec('CREATE TABLE IF NOT EXISTS category_order(category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,menu_order INTEGER NOT NULL)');
export const categoryOrderClause='COALESCE((SELECT menu_order FROM category_order WHERE category_id=c.id),2147483647),c.name,c.id';
export function ensureCategoryOrder(){
 db.exec('BEGIN IMMEDIATE');
 try{
  let position=one('SELECT COALESCE(MAX(menu_order),0) n FROM category_order').n;
  for(const item of all('SELECT id FROM categories WHERE id NOT IN (SELECT category_id FROM category_order) ORDER BY name,id'))run('INSERT INTO category_order(category_id,menu_order) VALUES(?,?)',item.id,position+=10);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
ensureCategoryOrder();
export const categoryOrder=()=>all('SELECT c.id FROM categories c ORDER BY '+categoryOrderClause).map(c=>c.id);
export function reorderCategories(order,previous){
 const valid=value=>Array.isArray(value)&&value.length>0&&value.length<=10000&&value.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(value).size===value.length;
 if(!valid(order)||!valid(previous)||order.length!==previous.length||order.some(id=>!previous.includes(id)))return {error:'Geçersiz kategori sıralaması.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  if(JSON.stringify(categoryOrder())!==JSON.stringify(previous)){db.exec('ROLLBACK');return {error:'Kategori listesi değişti. Sayfayı yenileyip tekrar sıralayın.',status:409};}
  order.forEach((id,index)=>run('INSERT INTO category_order(category_id,menu_order) VALUES(?,?) ON CONFLICT(category_id) DO UPDATE SET menu_order=excluded.menu_order',id,(index+1)*10));
  db.exec('COMMIT');return {ok:true};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
