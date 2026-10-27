// Preserve the observed publisher opt-outs, including historical tokens. These
// tokens are policy, not a registry of currently supported crawler identities.
const blocked=['Amazonbot','Applebot-Extended','Bytespider','CCBot','ClaudeBot','Diffbot','Google-Extended','GPTBot','omgili','anthropic-ai','Claude-Web','cohere-ai','MistralAI-Training','meta-externalagent','GoogleOther','Baiduspider','PetalBot','AwarioSmartBot','AwarioRssBot','Google-CloudVertexBot','QualifiedBot','Cotoyogi','ICC-Crawler','atlassian-bot','FishBot','BorderxBot','NavuBot','SemrushBot-SWA','WARDBot','magpie-crawler','KimiBot','CitibotSiteCrawler'];
export function robotsBody(config){
 if(!config.indexable)return 'User-agent: *\nDisallow: /\n';
 return '# Publisher policy mirrored from the public edge; keep both layers in sync.\nUser-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nDisallow: /is-birligi\nDisallow: /admin\nDisallow: /api/\nDisallow: /tema-servis/\nSitemap: '+config.origin+'/sitemap.xml\n\n'+blocked.map(bot=>'User-agent: '+bot+'\nDisallow: /\n').join('\n');
}
