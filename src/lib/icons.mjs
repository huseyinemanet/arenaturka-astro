import icons from './nucleo-icons.json' with {type:'json'};
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
// Static server rendering: no icon hydration, catalog download, or runtime license request.
/**
 * @param {string} [name]
 * @param {{size?:number,title?:string,className?:string,style?:string} & Record<string, string|number|boolean|null|undefined>} [options]
 */
export function icon(name='grid',{size=20,title,className='',style='',...attributes}={}) {
 const source=icons[name];
 if(!source)throw new Error('Unknown Nucleo icon: '+name);
 const attrs={width:size,height:size,...attributes,...(className?{class:className}:{}),...(style?{style}:{}),...(title?{'aria-hidden':undefined,role:'img','aria-label':title}:{})};
 let svg=source;
 for(const [key,value] of Object.entries(attrs)) {
  if(!/^[a-zA-Z][a-zA-Z0-9:-]*$/.test(key)||/^on/i.test(key))throw new Error('Invalid icon attribute');
  const pattern=new RegExp(' '+key+'="[^"]*"');
  svg=svg.replace(pattern,'');
  if(value!==undefined&&value!==null)svg=svg.replace('<svg','<svg '+key+'="'+escape(value)+'"');
 }
 return svg;
}
