import {useRef,useEffect,useState} from 'react';
import {format} from 'date-fns/format';
import {tr} from 'react-day-picker/locale/tr';
import {IconChevronDownOutline12} from 'nucleo-ui-outline-12/components/IconChevronDownOutline12';
import {Button} from './ui/button';
import {Calendar} from './ui/calendar';
import {Popover,PopoverContent,PopoverTrigger} from './ui/popover';

function parseDay(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;
 const [year,month,day]=value.split('-').map(Number),date=new Date(year,month-1,day,12);
 return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day?date:undefined;
}
export default function CommentDatePicker({name,label,value=''}:{name:string;label:string;value?:string}){
 const [date,setDate]=useState(()=>parseDay(value)),[open,setOpen]=useState(false);
 const input=useRef<HTMLInputElement>(null),id='comment-filter-'+name;
 useEffect(()=>{const form=input.current?.form;const reset=()=>{setDate(parseDay(value));setOpen(false);};form?.addEventListener('reset',reset);return()=>form?.removeEventListener('reset',reset);},[value]);
 return <div className="grid min-w-0 gap-2">
  <label htmlFor={id}>{label}</label>
  <input ref={input} type="hidden" name={name} value={date?format(date,'yyyy-MM-dd'):''}/>
  <Popover open={open} onOpenChange={setOpen}>
   <PopoverTrigger id={id} render={<Button type="button" variant="outline" className="w-full justify-between font-normal"/>}>
    <span>{date?format(date,'d MMMM yyyy',{locale:tr}):'Tarih seç'}</span><IconChevronDownOutline12 className="size-4 shrink-0" aria-hidden="true"/>
   </PopoverTrigger>
   <PopoverContent align="start" className="w-auto max-w-[calc(100vw-32px)] p-0" aria-label={label+' tarihi seç'}>
    <Calendar mode="single" locale={tr} labels={{labelNext:()=>'Sonraki ay',labelPrevious:()=>'Önceki ay'}} selected={date} defaultMonth={date} autoFocus className="[--cell-size:2rem]" onSelect={next=>{setDate(next);setOpen(false);}}/>
    <div className="border-t p-2"><Button type="button" variant="ghost" size="sm" className="w-full" disabled={!date} onClick={()=>{setDate(undefined);setOpen(false);}}>Tarihi temizle</Button></div>
   </PopoverContent>
  </Popover>
 </div>;
}
