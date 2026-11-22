import {controlAttributes,imageLoadingAttributes,type ProducerContext} from './control-attributes';
import {internalHref,navKey,subNavActive} from './urls.mjs';
export type {ProducerContext} from './control-attributes';
type Attributes=Record<string,any>;
export function producerAttributes(tag:string,attributes:Attributes,context:ProducerContext={}){
 const result={...attributes};
 if(tag==='img')return imageLoadingAttributes(result);
 if(tag==='a'&&result.href)result.href=internalHref(result.href);
 if(tag==='a'&&context.publicPath&&result['data-nav']){
  const {articleNavigation,publicPath}=context,key=result['data-nav'];
  if(articleNavigation){
   if(key===articleNavigation.primary)result['aria-current']='true';
   if(articleNavigation.category&&subNavActive(key,articleNavigation.category.path))result['aria-current']='true';
  }else{
   const active=navKey(publicPath);
   if(key===active||subNavActive(key,publicPath)||(active==='platform'&&key==='platform-'+publicPath.split('/')[2]))result['aria-current']='page';
  }
 }
 return controlAttributes(tag,result,context);
}
