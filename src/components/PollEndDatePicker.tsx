import {useEffect,useState} from 'react';
import {format} from 'date-fns';
import {tr} from 'react-day-picker/locale';
import {IconChevronDownOutline12} from 'nucleo-ui-outline-12/components/IconChevronDownOutline12';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Calendar} from './ui/calendar';
import {Popover,PopoverContent,PopoverTrigger} from './ui/popover';

// Calendar dates represent Istanbul's calendar day, independently of browser timezone.
const toDay=(value:string)=>value?new Date(Number(value.slice(0,4)),Number(value.slice(5,7))-1,Number(value.slice(8,10)),12):undefined;
const datePart=(date:Date)=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
export default function PollEndDatePicker({value}:{value:string}){
 const [date,setDate]=useState<Date|undefined>(()=>toDay(value));
 const [time,setTime]=useState(value.slice(11,16)||'12:00');
 const [open,setOpen]=useState(false),[disabled,setDisabled]=useState(false);
 useEffect(()=>{
  const mode=document.querySelector<HTMLSelectElement>('#poll-duration-mode');
  const sync=()=>{const unlimited=mode?.value==='1';setDisabled(unlimited);if(unlimited)setOpen(false);};
  sync();mode?.addEventListener('change',sync);return ()=>mode?.removeEventListener('change',sync);
 },[]);
 const update=(nextDate:Date|undefined,nextTime:string)=>{
  const field=document.querySelector<HTMLInputElement>('#poll-end-date');if(!field)return;
  field.value=nextDate&&nextTime?datePart(nextDate)+'T'+nextTime:'';
  field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));
 };
 return <div className="flex min-w-0 flex-col gap-3" data-poll-date-picker>
  <div className="flex min-w-0 flex-col gap-2">
   <label data-slot="label" htmlFor="poll-date-trigger" className="text-sm font-medium">Bitiş tarihi</label>
   <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger id="poll-date-trigger" disabled={disabled} aria-describedby="poll-date-zone" render={<Button type="button" variant="outline" className="w-full justify-between font-normal whitespace-normal text-left h-auto min-h-10"/>}>
     <span>{date?format(date,'d MMMM yyyy',{locale:tr}):'Tarih seç'}</span><IconChevronDownOutline12 className="size-4 shrink-0" aria-hidden="true"/>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-auto max-w-[calc(100vw-32px)] p-0" aria-label="Bitiş tarihi seç">
     <Calendar mode="single" required locale={tr} labels={{labelNext:()=>'Sonraki ay',labelPrevious:()=>'Önceki ay'}} selected={date} defaultMonth={date} autoFocus className="[--cell-size:2rem]" onSelect={next=>{setDate(next);update(next,time);setOpen(false);}}/>
    </PopoverContent>
   </Popover>
  </div>
  <div className="flex flex-col gap-2"><label data-slot="label" htmlFor="poll-end-time" className="text-sm font-medium">Bitiş saati</label><Input data-admin-field="" id="poll-end-time" type="time" step="60" value={time} disabled={disabled} aria-describedby="poll-date-zone" onChange={event=>{setTime(event.target.value);update(date,event.target.value);}}/></div>
  <p id="poll-date-zone" className="admin-field-help">İstanbul saati (UTC+3)</p>
 </div>;
}
