import {useRef} from 'react';
import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';
import {IconCheckOutline12} from 'nucleo-ui-outline-12/components/IconCheckOutline12';
import {IconEyeOutline12} from 'nucleo-ui-outline-12/components/IconEyeOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';

export default function PostRowActions({canDelete=false,id,title,slug,csrf,version,status}:{canDelete?:boolean;id:number;title:string;slug:string;csrf:string;version?:number;status:string}){
 const form=useRef<HTMLFormElement>(null),formId=`publish-post-${id}`;
 const publish=()=>{if(form.current&&!form.current.dataset.adminPending)form.current.requestSubmit();};
 return <><RowActionGroup canDelete={canDelete} label={'Haber işlemleri: '+title} moreLabel={'Diğer haber işlemleri: '+title}
  primary={<a href={'/admin/duzenle/'+id}>Düzenle</a>}
  primaryFormId={formId}
  menuItems={<>{status==='draft'&&<DropdownMenuItem onClick={publish}><IconCheckOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Yayınla</DropdownMenuItem>}<DropdownMenuItem className="text-foreground no-underline cursor-pointer" render={<a href={'/'+slug+'?preview=1'} target="_blank" rel="noopener"/>}><IconEyeOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Görüntüle</DropdownMenuItem></>}
  csrf={csrf} deleteAction="delete-post" deleteLabel="Sil" resource={title} fields={{id,version:version??0}}/>
  {status==='draft'&&<form ref={form} id={formId} action="/api/manage" method="post" hidden>
   <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="publish-post"/>
   <input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version??0}/>
  </form>}
 </>;
}
