import RowActionGroup from './RowActionGroup';
export default function PollRowActions({id,title,csrf}:{id:number;title:string;csrf:string}){
 return <RowActionGroup label={'Anket işlemleri: '+title} moreLabel={'Diğer anket işlemleri: '+title} primary={<a href={'/admin/anketler/'+id}>Düzenle</a>} csrf={csrf} deleteAction="trash-poll" deleteLabel="Çöpe taşı" resource={title} fields={{id}}/>;
}
