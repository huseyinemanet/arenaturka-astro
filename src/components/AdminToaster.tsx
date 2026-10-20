import {useEffect, useState} from 'react';
import {Toaster, toast} from './ui/toast';
import {consumeAdminNotice, subscribeAdminNotices} from '../lib/admin-toast';

export default function AdminToaster() {
 const [container, setContainer] = useState<HTMLElement>();
 useEffect(() => {
  const host = document.createElement('div'); host.dataset.adminToasts = '';
  // Native modal dialogs occupy the top layer. Move the same portal host inside
  // the active dialog so notices stay visible, interactive and in its focus cycle.
  const place = () => {
   const parent = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1) || document.body;
   if (host.parentElement !== parent) parent.append(host);
  };
  place(); setContainer(host);
  const observer = new MutationObserver(place);
  observer.observe(document.body, {subtree:true, attributes:true, attributeFilter:['open']});
  return () => {observer.disconnect(); host.remove();};
 }, []);
 useEffect(() => {
  if (!container) return;
  const unsubscribe = subscribeAdminNotices(({message, tone}) => toast.add({title:message, type:tone, timeout:5000, priority:tone === 'error' ? 'high' : 'low'}));
  consumeAdminNotice();
  const clear = () => toast.close();
  window.addEventListener('pagehide', clear);
  return () => {unsubscribe(); window.removeEventListener('pagehide', clear);};
 }, [container]);
 return container ? <Toaster container={container} timeout={5000} limit={3}/> : null;
}
