import RowActionGroup from './RowActionGroup';
type Props={id:number;name:string;csrf:string;transferCategories?:{id:number;name:string}[]};
export default function CategoryRowActions({id,name,csrf,transferCategories}:Props){
 return <RowActionGroup label={'Kategori işlemleri: '+name} moreLabel={'Diğer kategori işlemleri: '+name} primary={<button type="button" data-taxonomy-edit="category" data-taxonomy-id={id}>Düzenle</button>} csrf={csrf} deleteAction="delete-category" deleteLabel="Sil" resource={name} fields={{id}} transferCategories={transferCategories}/>;
}
