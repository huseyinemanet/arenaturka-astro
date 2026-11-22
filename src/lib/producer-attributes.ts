import {controlAttributes,imageLoadingAttributes,type ProducerContext} from './control-attributes';
import {internalHref,navKey,subNavActive} from './urls.mjs';
export type {ProducerContext} from './control-attributes';
type Attributes=Record<string,any>;
export function producerAttributes(tag:string,attributes:Attributes,context:ProducerContext={}){
 const result={...attributes};
 if(tag==='img')return imageLoadingAttributes(result);
 if(tag==='a'&&result.href)result.href=internalHref(result.href);
 if(tag==='a'&&context.publicPath&&result['data-nav']){
  const active=navKey(context.publicPath),key=result['data-nav'];
  if(key===active||subNavActive(key,context.publicPath)||(active==='platform'&&key==='platform-'+context.publicPath.split('/')[2]))result['aria-current']='page';
 }
 return controlAttributes(tag,result,context);
}
