import {IconCircleInfoOutline12} from 'nucleo-ui-outline-12/components/IconCircleInfoOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';

export default function GameSourceText({label,source}:{label:string;source:string}) {
 return <Dialog>
  <DialogTrigger type="button" aria-label={label+' için IGDB metnini gör'} title="IGDB metnini gör"
   className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
   <IconCircleInfoOutline12 width={14} height={14} strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>
  </DialogTrigger>
  <DialogContent className="sm:max-w-lg">
   <DialogHeader><DialogTitle>{label} · IGDB</DialogTitle></DialogHeader>
   <p className="max-h-[60dvh] overflow-y-auto whitespace-pre-wrap break-words text-sm">{source}</p>
  </DialogContent>
 </Dialog>;
}
