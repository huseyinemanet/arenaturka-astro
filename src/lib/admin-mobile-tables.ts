/** Keep desktop tables intact and expose their column labels in mobile cards. */
export function initAdminMobileTables(){
 const root=document.querySelector<HTMLElement>('.admin-main');if(!root)return;
 const decorateTables=()=>root.querySelectorAll<HTMLTableElement>('table.admin-table:not(.members-table)').forEach(table=>{
  const headings=Array.from(table.tHead?.rows[0]?.cells||[]);if(!headings.length)return;
  table.classList.add('admin-mobile-table');table.setAttribute('role','table');
  table.tHead?.setAttribute('role','rowgroup');
  Array.from(table.tBodies).forEach(body=>{
   body.setAttribute('role','rowgroup');
   Array.from(body.rows).forEach(row=>{
    row.setAttribute('role','row');
    if(Array.from(row.cells).some(cell=>cell.colSpan>1)){row.classList.add('mobile-table-group');return;}
    let primary=false;
    Array.from(row.cells).forEach((cell,index)=>{
     cell.setAttribute('role','cell');
     const heading=headings[index]?.textContent?.trim().replace(/\s+/g,' ')||'';
     const actions=/işlem|işlemler/i.test(heading.toLocaleLowerCase('tr-TR'))||(!heading&&index===headings.length-1);
     const selection=!!cell.querySelector('input[type="checkbox"]')&&!cell.textContent?.trim();
     cell.classList.toggle('mobile-table-actions',actions);cell.classList.toggle('mobile-table-select',selection);
     const title=!primary&&!selection&&!actions;
     cell.classList.toggle('mobile-table-primary',title);if(title)primary=true;
     cell.classList.toggle('mobile-table-detail',!title&&!selection&&!actions);
     cell.dataset.mobileLabel=heading.charAt(0).toLocaleUpperCase('tr-TR')+heading.slice(1).toLocaleLowerCase('tr-TR');
    });
   });
  });
 });
 const decorate=()=>{
  decorateTables();
  document.querySelectorAll('body.arena-management form,body.arena-management input:not([type="hidden"]),body.arena-management textarea,body.arena-management select').forEach(field=>{if(field.getAttribute('autocomplete')!=='off')field.setAttribute('autocomplete','off');});
 };
 let frame=0;
 const observer=new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;decorate();});});
 observer.observe(document.body,{childList:true,subtree:true});decorate();
 window.addEventListener('pagehide',()=>{observer.disconnect();cancelAnimationFrame(frame);},{once:true});
}
