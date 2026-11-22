import {cn} from './utils';
import {buttonVariants,type ButtonVariant,type ButtonSize} from './control-variants';
import {inputClasses} from './control-primitives/input';
import {textareaClasses} from './control-primitives/textarea';
import {labelClasses} from './control-primitives/label';
import {nativeSelectClasses} from './control-primitives/native-select';
export type ProducerContext={parentClass?:string;choiceLabel?:boolean;management?:boolean;publicPath?:string;articleNavigation?:App.Locals['articleNavigation']};
type Attributes=Record<string,any>;
export const present=(value:unknown)=>value!==undefined&&value!==null&&value!==false;
export function imageLoadingAttributes(attributes:Attributes):Attributes{
 const src=attributes.src;
 return src&&!/\.svg(?:[?#]|$)|^data:|\/tema\/assets\//i.test(src)&&!present(attributes['data-no-skeleton'])?{...attributes,'data-image-loading':''}:attributes;
}
// Attribute producers use the same primitives as React. No response or DOM is
// parsed: ancestors and label intent are explicit at the native call site.
export function controlAttributes(tag:string,attributes:Attributes,context:ProducerContext={}){
 let result={...attributes};
 const classes=result.class||'',parent=context.parentClass||'';
 if(result['data-slot']||result.type==='hidden'||present(result.hidden)||(tag==='input'&&['checkbox','radio'].includes(result.type)))return result;
 if(tag==='a'&&!/(?:^|\s)(?:button|icon-button|arena-load-more|page-numbers)(?:\s|$)/.test(classes))return result;
 let official:Attributes={},layout='';
 if(tag==='button'||tag==='a'||(tag==='div'&&result.role==='button')){
  const more=/arena-load-more/.test(classes),icon=/icon-button/.test(classes)||/(?:^|\s)inline-search(?:\s|$)/.test(parent);
  const outline=(tag==='a'&&!/(?:^|\s)(?:primary|dark)(?:\s|$)/.test(classes))||/secondary|editor-toolbar/.test(classes+' '+parent);
  const variant:ButtonVariant=result['data-ui-variant']||(more?'loadMore':icon?'ghost':outline?'outline':'default');
  const size:ButtonSize=result['data-ui-size']||(more?'loadMore':icon?'icon':/(?:^|\s)small-button(?:\s|$)/.test(classes)?'sm':'default');
  official={'data-slot':'button','data-variant':variant,'data-size':size,class:buttonVariants({variant,size})};
  layout=present(result['data-location-request'])?'h-auto p-0 text-inherit text-[length:inherit] leading-[inherit] font-[inherit] tracking-[inherit] font-normal bg-transparent':result['data-ui-class']||(/(?:^|\s)page-numbers(?:\s|$)/.test(classes)?'min-w-9 px-[9px] max-[700px]:min-w-7 max-[700px]:h-8 '+(/pagination-direction/.test(classes)?'max-[700px]:min-w-8 max-[700px]:w-8 max-[700px]:px-0':'max-[700px]:w-7 max-[700px]:px-0'):'');
 }else if(tag==='select'){
  official={'data-slot':'native-select','data-size':'default',class:nativeSelectClasses()};layout='text-foreground';
 }else if(tag==='label'){
  official={'data-slot':'label',class:labelClasses()};layout=context.choiceLabel?'items-center flex-row':'items-start flex-col';
 }else if(tag==='input'){
  if(result.type==null)result.type='text';
  official={type:result.type===undefined?'text':result.type,'data-slot':'input',class:inputClasses(result.type)};
  layout=context.management&&/(?:^|\s)search-field(?:\s|$)/.test(parent)?'pl-9':'';
 }else if(tag==='textarea')official={'data-slot':'textarea',class:textareaClasses()};
 else return result;
 result={...official,...result,'data-slot':official['data-slot'],class:cn(classes,official.class,layout)};
 delete result.style;
 return result;
}
