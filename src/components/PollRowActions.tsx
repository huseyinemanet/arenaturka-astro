import RowActionGroup from './RowActionGroup';
export default function PollRowActions({id,title,csrf,ended}:{id:number;title:string;csrf:string;ended:boolean}){
 return <div className="flex flex-wrap justify-end gap-2">{ended&&<form action="/api/manage" method="post"><input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="id" value={id}/><input type="hidden" name="action" value="reopen-poll"/><button className="button secondary small-button">Yeniden yayınla</button></form>}<RowActionGroup label={'Anket işlemleri: '+title} moreLabel={'Diğer anket işlemleri: '+title} primary={<a href={'/admin/anketler/'+id}>Düzenle</a>} csrf={csrf} deleteAction="trash-poll" deleteLabel="Çöpe taşı" resource={title} fields={{id}}/></div>;
}
