import {useRef} from 'react';
import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';
import {IconEyeOutline12} from 'nucleo-ui-outline-12/components/IconEyeOutline12';
import {IconShieldOutline12} from 'nucleo-ui-outline-12/components/IconShieldOutline12';
import {IconClockOutline12} from 'nucleo-ui-outline-12/components/IconClockOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
type Props={canDelete?:boolean;id:number;origin:string;status:string;author:string;title:string;csrf:string;version?:number;returnTo?:string};
export default function CommentRowActions({canDelete=false,id,origin,status,author,title,csrf,version=0,returnTo='/admin/yorumlar'}:Props){
 const formId=`comment-moderate-${origin}-${Math.abs(id)}`,spam=useRef<HTMLFormElement>(null),review=useRef<HTMLFormElement>(null);
 const target=status==='approved'||status==='trash'?'pending':'approved';
 const fields={id,origin,version,return_to:returnTo};
 const hidden=(state:string,id?:string,ref?:React.Ref<HTMLFormElement>)=><form id={id} ref={ref} action="/api/manage" method="post" hidden><input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="moderate-comment"/><input type="hidden" name="status" value={state}/>{Object.entries(fields).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}</form>;
 return <>
 <RowActionGroup canDelete={canDelete} label={'Yorum işlemleri: '+author} moreLabel={'Diğer yorum işlemleri: '+author}
  primary={<button type="submit" form={formId}>{status==='trash'?'Geri al':status==='approved'?'İncelemeye al':'Onayla'}</button>}
  primaryFormId={formId} csrf={csrf} deleteAction="delete-comment" deleteLabel="Çöp kutusuna taşı" resource={author+' · '+title} fields={fields}
  menuItems={<><DropdownMenuItem render={<a href={'/admin/yorumlar/'+id}/> }><IconEyeOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Detay ve geçmiş</DropdownMenuItem>{status!=='spam'&&status!=='trash'&&<DropdownMenuItem onClick={()=>spam.current?.requestSubmit()}><IconShieldOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Spam işaretle</DropdownMenuItem>}{status!=='pending'&&target!=='pending'&&<DropdownMenuItem onClick={()=>review.current?.requestSubmit()}><IconClockOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>İncelemeye al</DropdownMenuItem>}</>}/>
 {hidden(target,formId)}{hidden('spam',undefined,spam)}{hidden('pending',undefined,review)}
 </>;
}
