"use client"

import { Accordion as AccordionPrimitive } from '@base-ui/react/accordion';
import { IconChevronDownOutline12 } from 'nucleo-ui-outline-12/components/IconChevronDownOutline12';
import { cn } from '@/lib/utils';

function Accordion({className,...props}:AccordionPrimitive.Root.Props){
 return <AccordionPrimitive.Root data-slot="accordion" className={cn('flex w-full flex-col',className)} {...props}/>;
}
function AccordionItem({className,...props}:AccordionPrimitive.Item.Props){
 return <AccordionPrimitive.Item data-slot="accordion-item" className={cn('border-x-0 border-t-0 border-b border-solid border-border last:border-b-0',className)} {...props}/>;
}
function AccordionTrigger({className,children,...props}:AccordionPrimitive.Trigger.Props){
 return <AccordionPrimitive.Header className="flex"><AccordionPrimitive.Trigger data-slot="accordion-trigger" className={cn('group flex flex-1 cursor-pointer items-center justify-between gap-4 rounded-none border-0 bg-transparent px-0 py-4 text-foreground text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',className)} {...props}>{children}<IconChevronDownOutline12 aria-hidden="true" className="size-3 shrink-0 transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none"/></AccordionPrimitive.Trigger></AccordionPrimitive.Header>;
}
function AccordionContent({className,children,...props}:AccordionPrimitive.Panel.Props){
 return <AccordionPrimitive.Panel data-slot="accordion-content" keepMounted className="overflow-hidden" {...props}><div className={cn('grid gap-4 pb-4',className)}>{children}</div></AccordionPrimitive.Panel>;
}
export {Accordion,AccordionItem,AccordionTrigger,AccordionContent};
