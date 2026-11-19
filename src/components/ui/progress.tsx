import {Progress as ProgressPrimitive} from '@base-ui/react/progress';
import {cn} from '../../lib/utils';

export function Progress({className,children,...props}:ProgressPrimitive.Root.Props){
 return <ProgressPrimitive.Root data-slot="progress" className={cn('flex flex-wrap gap-3',className)} {...props}>
  {children}
  <ProgressPrimitive.Track data-slot="progress-track"
   className="relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted">
   <ProgressPrimitive.Indicator data-slot="progress-indicator"
    className="h-full bg-primary motion-safe:transition-all"/>
  </ProgressPrimitive.Track>
 </ProgressPrimitive.Root>;
}
