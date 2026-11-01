import {Accordion,AccordionItem,AccordionTrigger,AccordionContent} from './ui/accordion';
import {Button} from './ui/button';
import {IconClockOutline12} from 'nucleo-ui-outline-12/components/IconClockOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
type Entry={version:number;actor:string;operation:string;time:string;absoluteTime:string;iso:string;title:string;slug:string;status:string};
export default function ContentHistoryPanel({kind,id,version,csrf,entries}:{kind:'post'|'page';id:number;version:number;csrf:string;entries:Entry[]}){
 return <section className="panel content-history" aria-label="İçerik geçmişi">
  <Accordion><AccordionItem value="history"><AccordionTrigger className="content-history-heading px-4 py-4 max-[700px]:px-3"><span className="content-history-heading-copy"><IconClockOutline12 width={18} height={18} strokeWidth={NUCLEO_STROKE_WIDTH} data-nucleo="clock" aria-hidden="true"/><span>İçerik geçmişi</span><span className="admin-badge">Sürüm {version}</span></span></AccordionTrigger>
   <AccordionContent className="content-history-body px-4 pb-4 max-[700px]:px-3">
    <p className="admin-section-description">Son 50 kayıt saklanır. Geri yükleme yeni bir taslak oluşturur ve mevcut geçmişi korur. Kalıcı silme, içeriği ve geçmişini kaldırır.</p>
    {entries.length?<Accordion className="content-history-list">{entries.map(entry=><AccordionItem key={entry.version} value={String(entry.version)}>
     <AccordionTrigger className="content-history-trigger"><span className="content-history-revision"><span><strong>Sürüm {entry.version}</strong>{entry.version===version&&<span className="admin-badge status-ok">Güncel</span>}</span><small>{entry.operation} · <time dateTime={entry.iso} title={entry.absoluteTime}>{entry.time}</time></small></span></AccordionTrigger>
     <AccordionContent className="content-history-revision-body"><p className="content-history-title">{entry.title}</p><dl className="content-history-meta"><div><dt>Durum</dt><dd><span className="admin-badge">{entry.status}</span></dd></div><div><dt>Düzenleyen</dt><dd>{entry.actor}</dd></div><div className="content-history-address"><dt>Adres</dt><dd>/{entry.slug}</dd></div></dl>
      <div className="content-history-actions"><Button type="button" asChild variant="outline" size="sm"><a href={'/admin/gecmis?tur='+kind+'&id='+id+'&surum='+entry.version} target="_blank" rel="noopener">Güncel sürümle karşılaştır</a></Button>
       {entry.version!==version&&<form data-content-history-restore method="post" action="/api/manage" data-confirm-resource={entry.title}>
        <input type="hidden" name="action" value="restore-content-revision"/><input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="kind" value={kind}/><input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/><input type="hidden" name="target_version" value={entry.version}/><Button type="submit" variant="outline" size="sm">Taslak olarak geri yükle</Button>
       </form>}
      </div>
     </AccordionContent>
    </AccordionItem>)}</Accordion>:<p className="small muted">Henüz geçmiş kaydı yok.</p>}
   </AccordionContent>
  </AccordionItem></Accordion>
 </section>;
}
