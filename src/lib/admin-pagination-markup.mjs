import {pagination} from './pagination.mjs';
import {adminPage} from './admin-pagination.mjs';

export function renderAdminPagination({total,limit,hrefForPage,label,page:requestedPage}){
 if(total<=0)return '';
 const page=adminPage(requestedPage,total,limit);
 const number=new Intl.NumberFormat('tr-TR');
 const first=number.format((page-1)*limit+1);
 const last=number.format(Math.min(page*limit,total));
 return `<div class="admin-list-pagination"><p class="admin-pagination-summary">${number.format(total)} kayıttan ${first}–${last} arası</p>${pagination({page},total,limit,hrefForPage,label)}</div>`;
}
