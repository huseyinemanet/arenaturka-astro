import {IconCircleInfoOutline12} from 'nucleo-ui-outline-12/components/IconCircleInfoOutline12';
import {Button} from './ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';

export default function GameSourceText({label,source}:{label:string;source:string}) {
 return <Dialog>
  <DialogTrigger aria-label={label+' için IGDB metnini gör'} title="IGDB metnini gör"
   render={<Button type="button" variant="ghost" size="icon-sm" className="size-6 text-muted-foreground"/>}>
   <IconCircleInfoOutline12 aria-hidden="true"/>
  </DialogTrigger>
  <DialogContent className="sm:max-w-lg">
   <DialogHeader><DialogTitle>{label} · IGDB</DialogTitle></DialogHeader>
   <p className="max-h-[60dvh] overflow-y-auto whitespace-pre-wrap break-words text-sm">{source}</p>
  </DialogContent>
 </Dialog>;
}
