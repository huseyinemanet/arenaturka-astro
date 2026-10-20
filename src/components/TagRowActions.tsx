import RowActionGroup from './RowActionGroup';
export default function TagRowActions({id,name,csrf,href}:{id:number;name:string;csrf:string;href:string}){
 return <RowActionGroup label={'Etiket işlemleri: '+name} moreLabel={'Diğer etiket işlemleri: '+name} primary={<a href={href} data-taxonomy-edit="tag" data-taxonomy-id={id}>Düzenle</a>} csrf={csrf} deleteAction="delete-tag" deleteLabel="Sil" resource={name} fields={{id}}/>;
}
