import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';
import {IconEyeOutline12} from 'nucleo-ui-outline-12/components/IconEyeOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';

export default function PostRowActions({id,title,slug,csrf,version}:{id:number;title:string;slug:string;csrf:string;version?:number}){
 return <RowActionGroup label={'Haber işlemleri: '+title} moreLabel={'Diğer haber işlemleri: '+title}
  primary={<a href={'/admin/duzenle/'+id}>Düzenle</a>}
  menuItems={<DropdownMenuItem className="text-foreground no-underline cursor-pointer" render={<a href={'/'+slug+'?preview=1'} target="_blank" rel="noopener"/>}><IconEyeOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Görüntüle</DropdownMenuItem>}
  csrf={csrf} deleteAction="delete-post" deleteLabel="Sil" resource={title} fields={{id,version:version??0}}/>;
}
