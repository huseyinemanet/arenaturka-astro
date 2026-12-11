import RowActionGroup from './RowActionGroup';
type Props={canDelete?:boolean;id:number;name:string;csrf:string;transferCategories?:{id:number;name:string}[]};
export default function CategoryRowActions({canDelete=false,id,name,csrf,transferCategories}:Props){
 return <RowActionGroup canDelete={canDelete} label={'Kategori işlemleri: '+name} moreLabel={'Diğer kategori işlemleri: '+name} primary={<button type="button" data-taxonomy-edit="category" data-taxonomy-id={id}>Düzenle</button>} csrf={csrf} deleteAction="delete-category" deleteLabel="Sil" resource={name} fields={{id}} transferCategories={transferCategories}/>;
}
