export type FeedbackTone='info'|'success'|'error'|'loading';
// Shared feedback keeps messages as text and updates urgency with the state.
export function setAdminFeedback(element:HTMLElement,message:string,tone:FeedbackTone='info'){
 const description=element.querySelector<HTMLElement>('[data-slot="alert-description"]');
 if(description)description.textContent=message;
 element.dataset.tone=tone;element.hidden=!message;
 element.setAttribute('role',tone==='error'?'alert':'status');
 if(tone==='loading')element.setAttribute('aria-busy','true');else element.removeAttribute('aria-busy');
}
