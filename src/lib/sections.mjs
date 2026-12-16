// Site sections group existing categories without schema changes. Category names must match
// /admin/kategoriler exactly. Add a category there, list its name here, and it joins the section.
export const SECTIONS={
 teknoloji:{short:'Teknoloji',title:'Teknoloji Haberleri',categories:['Donanım','Yazılım ve İşletim Sistemleri','Mobil Teknoloji','Yapay Zeka','Siber Güvenlik','İnternet Kültürü','Teknoloji Haberleri','Sosyal Medya','Giyilebilir Teknoloji','Akıllı Ev']},
 otomobil:{short:'Otomobil',title:'Otomobil Haberleri',categories:['Otomobil Haberleri','Elektrikli Araçlar']},
 eglence:{short:'Dizi ve Film',title:'Dizi ve Film Haberleri',categories:['Dizi ve Film Haberleri','Dizi ve Film Önerileri','Dizi ve Film İncelemeleri']}
};
export const sectionPath=key=>'/bolum/'+key;
export function sectionCategoryIds(key,categories){
 const section=SECTIONS[key];
 return section?categories.filter(c=>section.categories.includes(c.name)).map(c=>c.id):[];
}

// Category names shown in the shared sub menu on general pages (home, news list, search).
export const MIXED_SUBMENU=['Oyun Haberleri','Donanım','Yapay Zeka','Otomobil Haberleri','Dizi ve Film Haberleri'];
// Resolves the sub menu context: a section key, 'oyun' (platform menu) or 'genel' (mixed menu).
// categoryName is the category of an article or category archive. No pathname means 'oyun'.
export function sectionOf(pathname,categoryName=''){
 if(typeof pathname!=='string')return 'oyun';
 const m=/^\/bolum\/([a-z0-9-]+)/.exec(pathname);
 if(m&&SECTIONS[m[1]])return m[1];
 if(categoryName){
  for(const [key,section] of Object.entries(SECTIONS))if(section.categories.includes(categoryName))return key;
  return 'oyun';
 }
 return /^\/(platform|oyun|oyunlar|ne-oynasam|oyun-cikis-takvimi|hileler)(\/|$)/.test(pathname)?'oyun':'genel';
}
