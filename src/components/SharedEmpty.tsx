import {controlAttributes} from '../lib/control-attributes';
import {renderToStaticMarkup} from 'react-dom/server';
import {Empty,EmptyHeader,EmptyMedia,EmptyTitle,EmptyDescription,EmptyContent} from './ui/empty';
import {icon as renderIcon} from '../lib/icons.mjs';

type EmptyStateProps={title:string;description?:string;icon?:string;href?:string;action?:string;id?:string;className?:string;titleAs?:'h2'|'p'};
export default function SharedEmpty({title,description,icon='search',href,action='Filtreleri temizle',id,className='',titleAs='h2'}:EmptyStateProps){
 const {class:actionClass,...actionAttributes}=controlAttributes('a',{class:'button secondary','data-ui-class':'text-foreground'});
 return <Empty className={'site-empty '+className}>
  <EmptyHeader>
   <EmptyMedia variant="icon" dangerouslySetInnerHTML={{__html:renderIcon(icon,{size:24})}}/>
   <EmptyTitle id={id} as={titleAs}>{title}</EmptyTitle>
   {description&&<EmptyDescription>{description}</EmptyDescription>}
  </EmptyHeader>
  {href&&<EmptyContent><a {...actionAttributes} className={actionClass} href={href}>{action}</a></EmptyContent>}
 </Empty>;
}
// Used by native HTML templates without adding browser hydration.
export function renderEmptyState(props:EmptyStateProps){return renderToStaticMarkup(<SharedEmpty {...props}/>);}
