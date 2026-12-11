import {useRef} from 'react';
import {IconRefreshClockwiseOutline12} from 'nucleo-ui-outline-12/components/IconRefreshClockwiseOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';

export default function PollRowActions({canDelete=false,id,title,csrf,ended}:{canDelete?:boolean;id:number;title:string;csrf:string;ended:boolean}){
 const form=useRef<HTMLFormElement>(null),formId=`reopen-poll-${id}`;
 const reopen=()=>{if(form.current&&!form.current.dataset.adminPending)form.current.requestSubmit();};
 return <>
  <RowActionGroup canDelete={canDelete} label={'Anket işlemleri: '+title} moreLabel={'Diğer anket işlemleri: '+title}
   primary={<a href={'/admin/anketler/'+id}>Düzenle</a>}
   primaryFormId={ended?formId:undefined}
   menuItems={ended?<DropdownMenuItem onClick={reopen}><IconRefreshClockwiseOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Yeniden yayınla</DropdownMenuItem>:undefined}
   csrf={csrf} deleteAction="trash-poll" deleteLabel="Çöpe taşı" resource={title} fields={{id}}/>
  {ended&&<form ref={form} id={formId} action="/api/manage" method="post" hidden>
   <input type="hidden" name="csrf" value={csrf}/>
   <input type="hidden" name="action" value="reopen-poll"/>
   <input type="hidden" name="id" value={id}/>
  </form>}
 </>;
}
