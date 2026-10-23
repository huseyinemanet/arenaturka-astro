import {Popover,PopoverTrigger,PopoverContent} from './ui/popover';
import {IconCircleInfoOutline12} from 'nucleo-ui-outline-12/components/IconCircleInfoOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
export default function PartnershipFieldHelp({label,message}:{label:string;message:string}){
 return <Popover><PopoverTrigger type="button" openOnHover delay={200} aria-label={label+' hakkında bilgi'} className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><IconCircleInfoOutline12 width={14} height={14} strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/></PopoverTrigger><PopoverContent side="top" className="max-w-[calc(100vw-32px)] text-xs leading-relaxed">{message}</PopoverContent></Popover>;
}
