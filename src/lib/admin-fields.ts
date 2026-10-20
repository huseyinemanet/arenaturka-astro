export type AdminField={id:string;captionId?:string;helpIds:string[]};
type FieldContext={adminFieldSequence?:number};
// Request-owned IDs, never a module counter shared by visitors. Existing IDs
// remain authoritative; derived names are explicit in label/control producers.
export function nextAdminFieldId(context:FieldContext){
 context.adminFieldSequence=(context.adminFieldSequence||0)+1;
 return 'arena-admin-field-'+context.adminFieldSequence;
}
export function adminField(context:FieldContext,id?:string,caption=false,helpIds:(string|undefined)[]=[]):AdminField{
 id ||= nextAdminFieldId(context);
 return {id,captionId:caption?'arena-admin-caption-'+id:undefined,helpIds:helpIds.map((value,i)=>value||'arena-admin-help-'+id+'-'+(i+1))};
}
export function describedBy(current:string|undefined,helpIds:string[]){return [...new Set((current||'').split(/\s+/).filter(Boolean).concat(helpIds))].join(' ')||undefined;}
