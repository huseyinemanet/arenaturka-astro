import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';
import {notifyAdmin} from '../lib/admin-toast';
type Props={canDelete?:boolean;id:number;name:string;url:string;csrf:string;compact?:boolean};
export default function MediaRowActions({canDelete=false,id,name,url,csrf,compact=false}:Props){
 const copy=async()=>{try{await navigator.clipboard.writeText(new URL(url,location.origin).href);notifyAdmin('Medya bağlantısı panoya kopyalandı.');}catch{notifyAdmin('Bağlantı kopyalanamadı. Panoya erişim iznini kontrol et.','error');}};
 return <RowActionGroup canDelete={canDelete} compact={compact} label={'Medya işlemleri: '+name} moreLabel={'Diğer medya işlemleri: '+name} primary={<a href={'/admin/medya/'+id} aria-label={'Görseli düzenle: '+name}>Düzenle</a>} menuItems={<><DropdownMenuItem onClick={copy} aria-label="Bağlantıyı kopyala">Kopyala</DropdownMenuItem><DropdownMenuItem render={<a href={url} target="_blank" rel="noopener noreferrer"/>}>Görüntüle</DropdownMenuItem></>} csrf={csrf} deleteAction="delete-media" deleteLabel="Sil" resource={name} fields={{id}}/>;
}
