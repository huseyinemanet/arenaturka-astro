import {initSortableOrder} from './sortable-order';
import {navigateAdminResult} from './admin-actions';
export function initPageOrder(){
 initSortableOrder(result=>{
  // Reordering advances page versions. Reload the rendered rows and React
  // actions together instead of attaching fresh tokens to stale row contents.
  navigateAdminResult({...result,location:window.location.href});
 });
}
