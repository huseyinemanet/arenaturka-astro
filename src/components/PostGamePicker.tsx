import {useEffect,useRef,useState} from 'react';
import {Combobox} from '@base-ui/react/combobox';
import {Input} from './ui/input';
import {Button} from './ui/button';
import {IconMagnifierOutline12} from 'nucleo-ui-outline-12/components/IconMagnifierOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {IconGamepadOutline12} from 'nucleo-ui-outline-12/components/IconGamepadOutline12';
import {IconXmarkOutline12} from 'nucleo-ui-outline-12/components/IconXmarkOutline12';

type Game={id:number;name:string;cover:string;genres:string[]};
function GameLabel({game}:{game:Game}){
 return <>
  {game.cover?<img src={game.cover} alt="" width={32} height={42} className="h-[42px] w-8 shrink-0 rounded object-cover"/>:
   <span className="grid h-[42px] w-8 shrink-0 place-items-center rounded bg-muted" aria-hidden="true"><IconGamepadOutline12/></span>}
  <span className="min-w-0">
   <span className="block text-sm text-foreground">{game.name}</span>
   {game.genres.length>0&&<span className="block text-xs text-muted-foreground">{game.genres.join(' · ')}</span>}
  </span>
 </>;
}

export default function PostGamePicker({initialGame,version}:{initialGame:Game|null;version:number}){
 const [selected,choose]=useState(initialGame);
 const [query,setQuery]=useState(''),[games,setGames]=useState<Game[]>([]);
 const [open,setOpen]=useState(false);
 const [loading,setLoading]=useState(false),[error,setError]=useState(false);
 const host=useRef<HTMLDivElement>(null);
 const dirty=selected?.id!==initialGame?.id;
 const lastSelection=useRef(initialGame?.id);
 useEffect(()=>{
  if(lastSelection.current===selected?.id)return;
  lastSelection.current=selected?.id;
  host.current?.closest('form')?.dispatchEvent(new Event('change',{bubbles:true}));
 },[selected]);
 function change(game:Game|null){
  choose(game);
  setQuery('');
 }
 useEffect(()=>{
  const term=query.trim();
  if(!open)return;
  const controller=new AbortController();
  setGames([]);setLoading(true);setError(false);
  const timer=window.setTimeout(async()=>{
   try{
    const response=await fetch('/api/post-game-search?q='+encodeURIComponent(term),{signal:controller.signal});
    if(!response.ok)throw Error('unavailable');
    const data=await response.json();
    if(!controller.signal.aborted)setGames(data.games);
   }catch{if(!controller.signal.aborted)setError(true);}
   finally{if(!controller.signal.aborted)setLoading(false);}
  },term?180:0);
  return ()=>{window.clearTimeout(timer);controller.abort();};
 },[query,open]);
 return <div ref={host} className="grid min-w-0 gap-2">
  {dirty&&<><input type="hidden" name="post_game_id" value={selected?.id??''}/><input type="hidden" name="game_control_version" value={version}/></>}
  {selected&&<div className="flex min-w-0 items-center gap-2 rounded-md border border-border p-2">
   <GameLabel game={selected}/>
   <Button type="button" className="ml-auto shrink-0" variant="ghost" size="icon-xs" aria-label="Otomatik eşleşmeye dön" title="Otomatik eşleşmeye dön" onClick={()=>change(null)}><IconXmarkOutline12/></Button>
  </div>}
  <Combobox.Root<Game> items={games} value={null} inputValue={query} onInputValueChange={setQuery} onOpenChange={setOpen}
   filter={null} itemToStringLabel={game=>game.name} onValueChange={game=>{if(game)change(game);}}>
   <div className="search-field">
    <IconMagnifierOutline12 data-nucleo="search" strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>
    <Combobox.Input render={<Input className="pl-9" data-admin-field="" autoComplete="off" aria-label="Oyun ara" placeholder="Oyun ara…"/>} maxLength={120}/>
   </div>
   <Combobox.Portal>
    <Combobox.Positioner sideOffset={5} className="z-50">
     <Combobox.Popup data-slot="combobox-popup" className="w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-hidden p-1">
      <Combobox.Empty className="px-2 py-1 text-xs text-muted-foreground">{error?'Oyunlar aranamadı.':loading?'Oyunlar aranıyor…':'Oyun bulunamadı.'}</Combobox.Empty>
      <Combobox.List className="max-h-64 overflow-auto">
       {(game:Game)=><Combobox.Item key={game.id} value={game} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-sm p-2 outline-none data-highlighted:bg-accent"><GameLabel game={game}/></Combobox.Item>}
      </Combobox.List>
     </Combobox.Popup>
    </Combobox.Positioner>
   </Combobox.Portal>
  </Combobox.Root>
 </div>;
}
