import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';
import {IconEyeOutline12} from 'nucleo-ui-outline-12/components/IconEyeOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';

type Props={canDelete?:boolean;id:number;igdbId:number;updatedAt:number;revision:string;name:string;editHref:string;publicHref?:string;csrf:string};

export default function GameRowActions({canDelete=false,id,igdbId,updatedAt,revision,name,editHref,publicHref,csrf}:Props){
 return <RowActionGroup canDelete={canDelete} label={'Oyun işlemleri: '+name} moreLabel={'Diğer oyun işlemleri: '+name}
  primary={<a href={editHref} aria-label={name+' oyununu düzenle'}>Düzenle</a>}
  menuItems={<DropdownMenuItem disabled={!publicHref} nativeButton={!publicHref}
   render={publicHref?<a href={publicHref} target="_blank" rel="noopener"/>:undefined}>
   <IconEyeOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>
   {publicHref?'Oyun sayfasını aç':'Oyun sayfası yayında değil'}
  </DropdownMenuItem>}
  csrf={csrf} deleteAction="delete-game" deleteLabel="Sil" resource={name}
  fields={{game_id:id,igdb_id:igdbId,updated_at:updatedAt,profile_revision:revision}}/>;
}
