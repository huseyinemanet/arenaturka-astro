import RowActionGroup from './RowActionGroup';

type Props={id:number;origin:string;status:string;author:string;title:string;csrf:string};
export default function CommentRowActions({id,origin,status,author,title,csrf}:Props){
 const formId=`comment-moderate-${origin}-${Math.abs(id)}`;
 return <>
  <RowActionGroup label={'Yorum işlemleri: '+author} moreLabel={'Diğer yorum işlemleri: '+author}
   primary={<button type="submit" form={formId}>{status==='approved'?'Yorumu gizle':'Yorumu onayla'}</button>}
   primaryFormId={formId} csrf={csrf} deleteAction="delete-comment" deleteLabel="Sil"
   resource={author+' · '+title} fields={{id,origin}}/>
  <form id={formId} action="/api/manage" method="post" hidden>
   <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="moderate-comment"/>
   <input type="hidden" name="id" value={id}/><input type="hidden" name="origin" value={origin}/>
   <input type="hidden" name="status" value={status==='approved'?'hidden':'approved'}/>
  </form>
 </>;
}
