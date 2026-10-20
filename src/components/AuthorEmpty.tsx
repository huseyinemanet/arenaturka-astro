import {renderEmptyState} from './SharedEmpty';
export function renderAuthorEmpty(){
 return renderEmptyState({className:'author-empty',icon:'file',title:'Henüz haber yok',description:'Bu üyenin henüz yayımlanmış bir haberi yok.'});
}
