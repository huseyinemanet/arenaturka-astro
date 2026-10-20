import {cn} from '../utils';
import type {ClassValue} from 'clsx';

export function inputClasses(type?:string,className?:ClassValue){
 return cn(
        "box-border border-solid font-sans text-foreground h-[var(--control-height,2.25rem)] w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        type === "color" && "w-16 p-1",
        type === "file" && "px-0 py-0 file:h-[calc(var(--control-height,2.25rem)-2px)] file:mr-3 file:px-3 file:py-0 file:border-r file:border-solid file:border-input file:bg-muted/50 file:text-[length:var(--control-font-size,14px)] file:cursor-pointer hover:file:bg-muted",
        className
      );
}

