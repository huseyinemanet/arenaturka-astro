// The old whole-library JSON response has moved to the guarded, asynchronous UI.
export const GET=()=>new Response(null,{status:303,headers:{Location:'/admin/icerik-aktarimi','Cache-Control':'private, no-store'}});
