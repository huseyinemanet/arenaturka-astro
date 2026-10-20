import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseDocument} from 'htmlparser2';
import {Button} from '../src/components/ui/button';
import {Input} from '../src/components/ui/input';
import {Textarea} from '../src/components/ui/textarea';
import {Label} from '../src/components/ui/label';
import {NativeSelect,NativeSelectOption,NativeSelectOptGroup} from '../src/components/ui/native-select';
import {astroRenderer} from './helpers/render-astro.mjs';

// Compare markup semantics, including full classes, SVG artwork and native form
// attributes. Ignore attribute order and outer formatting whitespace only.
const tree=html=>{
 const visit=node=>node.type==='text'?{text:node.data}:{name:node.name,attributes:node.attribs,children:(node.children||[]).map(visit)};
 return parseDocument(html).children.filter(n=>n.type!=='text'||n.data.trim()).map(visit);
};
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

test('Actual Astro controls preserve React attributes, values, variants and Nucleo select artwork',async()=>{
 const renderer=await astroRenderer();
 try{
  const compare=async(name,Component,reactProps,astroProps=reactProps,text)=>{
   const expected=renderToStaticMarkup(createElement(Component,reactProps,text));
   const actual=await renderer.render('src/components/controls/'+name+'.astro',astroProps,text===undefined?{}:{default:escape(text)});
   assert.deepEqual(tree(actual),tree(expected),name+' '+JSON.stringify(reactProps));
   assert.doesNotMatch(actual,/<astro-island|<script/,'Server primitives need no hydration');
  };
  for(const type of ['text','email','password','search','number','date','file','color','hidden']){
   const props={type,name:'field',id:'field',form:'external',required:true,disabled:true,'aria-invalid':'true','aria-describedby':'help','data-hook':'retained',className:'max-w-full'};
   if(type!=='file')props.defaultValue=type==='color'?'#64748b':'İzmir & İstanbul';
   const {className,defaultValue,...rest}=props;
   await compare('Input',Input,props,{...rest,class:className,value:defaultValue});
  }
  for(const variant of ['default','outline','ghost','destructive','secondary','link','loadMore'])for(const size of ['default','wrap','xs','sm','lg','icon','icon-xs','icon-sm','icon-lg','loadMore']){
   const props={variant,size,type:'submit',name:'action',value:'save',form:'external',disabled:true,'aria-label':'Gönder',className:'max-w-full'};
   const {className,...rest}=props;
   await compare('Button',Button,props,{...rest,class:className},'Gönder & devam');
  }
  const link=await renderer.render('src/components/controls/Button.astro',{as:'a',variant:'outline',href:'/haberler',class:'w-full','aria-current':'page'},{default:'Haberler'});
  const reactLink=renderToStaticMarkup(createElement(Button,{asChild:true,variant:'outline',className:'w-full'},createElement('a',{href:'/haberler','aria-current':'page'},'Haberler')));
  assert.deepEqual(tree(link),tree(reactLink));
  const textarea={name:'comment',id:'comment',rows:5,minLength:5,maxLength:300,required:true,readOnly:true,'aria-describedby':'help',className:'w-full'};
  for(const value of ['Türkçe <örnek> & metin','Satır 1\nSatır 2','\nBaşlangıç satırı','']){
   const {className,minLength,maxLength,readOnly,...rest}=textarea;
   await compare('Textarea',Textarea,{...textarea,defaultValue:value},{...rest,class:className,minlength:minLength,maxlength:maxLength,readonly:readOnly,value});
  }
  const slotValue='\nTürkçe <slot> & metin';
  const slotTextarea=await renderer.render('src/components/controls/Textarea.astro',{name:'slot'},{default:escape(slotValue)});
  assert.deepEqual(tree(slotTextarea),tree(renderToStaticMarkup(createElement(Textarea,{name:'slot',defaultValue:slotValue}))));
  await compare('Label',Label,{htmlFor:'field',className:'items-start flex-col'},{for:'field',class:'items-start flex-col'},'Alan & açıklama');
  await compare('NativeSelectOption',NativeSelectOption,{value:'35',disabled:true},{value:'35',disabled:true},'İzmir & çevresi');
  await compare('NativeSelectOptGroup',NativeSelectOptGroup,{label:'Bölgeler',disabled:true},{label:'Bölgeler',disabled:true},'Grup');
  for(const size of ['default','sm']){
   const options=[createElement('option',{key:'a',value:'0'},'Tümü'),createElement('option',{key:'b',value:'35','data-path':'/kategori/oyun'},'İzmir')];
   const props={size,name:'category',id:'category',form:'external',defaultValue:'35',required:true,disabled:true,'aria-label':'Kategori',className:'w-full'};
   const expected=renderToStaticMarkup(createElement(NativeSelect,props,options));
   const {className,defaultValue,...rest}=props;
   const actual=await renderer.render('src/components/controls/NativeSelect.astro',{...rest,class:className},{default:'<option value="0">Tümü</option><option value="35" data-path="/kategori/oyun" selected>İzmir</option>'});
   assert.deepEqual(tree(actual),tree(expected),'Select '+size);
  }
 }finally{await renderer.close();}
});
