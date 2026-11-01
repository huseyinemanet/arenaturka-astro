import {Button} from './ui/button';
import {createRoot} from 'react-dom/client';
import {useEffect,useRef} from 'react';
import {Tooltip,TooltipContent,TooltipProvider,TooltipTrigger} from './ui/tooltip';
function Heading({label,icon}:{label:string;icon:Node}){
 const host=useRef<HTMLSpanElement>(null);
 useEffect(()=>{host.current?.replaceChildren(icon);},[icon]);
 return <TooltipProvider><Tooltip><TooltipTrigger aria-label={label} render={<Button type="button" variant="ghost" size="icon-sm" className="size-7 text-muted-foreground"/>}><span ref={host} aria-hidden="true"/></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip></TooltipProvider>;
}
export function mountSearchMetricHeading(cell:HTMLElement,label:string,icon:Node){const root=createRoot(cell);root.render(<Heading label={label} icon={icon}/>);return()=>root.unmount();}
