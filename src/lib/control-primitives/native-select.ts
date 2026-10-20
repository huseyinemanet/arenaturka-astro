import {cn} from '../utils';
import type {ClassValue} from 'clsx';

export function nativeSelectClasses(className?:ClassValue){
 return cn(
          "box-border border-solid font-sans text-foreground h-[var(--control-height,2.25rem)] w-full min-w-0 appearance-none rounded-md border border-input bg-transparent px-3 py-1 pr-9 text-[length:var(--control-font-size,1rem)] leading-5 shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed data-[size=sm]:h-8 data-[size=sm]:py-1 dark:bg-input/30 dark:hover:bg-input/50",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
          className
        );
}


export type NativeSelectSize='sm'|'default';
export const nativeSelectWrapperClass='group/native-select relative w-fit has-[select:disabled]:opacity-50';
export const nativeSelectIconClass='pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground opacity-50 select-none';
export const nativeSelectOptionClasses=(className?:ClassValue)=>cn('bg-[Canvas] text-[CanvasText]',className);
