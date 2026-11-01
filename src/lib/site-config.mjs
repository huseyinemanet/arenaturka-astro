// Indexing requires an explicit production environment and the public origin.
export function siteConfig(env=process.env){
 const stage=env.SITE_ENV==='production'?'production':'staging';
 const url=new URL(env.PUBLIC_SITE_URL||'https://arenaturka.com');
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('PUBLIC_SITE_URL must be a site origin');
 const indexable=stage==='production'&&url.protocol==='https:'&&['arenaturka.com','www.arenaturka.com'].includes(url.hostname);
 if(stage==='production'&&!indexable)throw new Error('Production SEO requires the public ArenaTurka HTTPS origin');
 return {origin:url.origin,indexable,robots:indexable?'index,follow,max-image-preview:large':'noindex,nofollow,noarchive'};
}
export const SEO=siteConfig();

export function robotsForPage(path,status=200,preview=false,config=SEO){
 const privatePage=/^\/(?:is-birligi|admin|api|auth|giris|kayit|parolami-unuttum|parola-sifirla|eposta-dogrula|hesabim|tema-servis|yorum-gonder|yorum-bildir)(?:\/|$)/.test(path);
 const searchPage=/^\/(?:arama|konu-etiketleri\/arama|kategori\/[^/]+\/arama)(?:\/|$)/.test(path);
 return !config.indexable||status>=400||preview||privatePage||searchPage?'noindex,nofollow,noarchive':config.robots;
}
