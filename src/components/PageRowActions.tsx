import RowActionGroup from './RowActionGroup';
export default function PageRowActions({id,title,csrf,version}:{id:number;title:string;csrf:string;version?:number}){
 return <RowActionGroup label={'Sayfa işlemleri: '+title} moreLabel={'Diğer sayfa işlemleri: '+title} primary={<a href={'/admin/sayfalar/'+id}>Düzenle</a>} csrf={csrf} deleteAction="trash-page" deleteLabel="Çöpe taşı" resource={title} fields={{id,version:version??0}}/>;
}
