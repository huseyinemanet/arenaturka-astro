import type {ComponentProps} from 'react';
import {cn} from '@/lib/utils';
// Match the existing admin empty-state, without a separate visual theme.
function Empty({className,...props}:ComponentProps<'div'>){return <div data-slot="empty" className={cn('empty-state',className)} {...props}/>}
function EmptyHeader(props:ComponentProps<'div'>){return <div data-slot="empty-header" {...props}/>}
function EmptyTitle({as:Tag='h2',...props}:ComponentProps<'h2'>&{as?:'h2'|'p'}){return <Tag data-slot="empty-title" {...props}/>}
function EmptyDescription(props:ComponentProps<'p'>){return <p data-slot="empty-description" {...props}/>}
function EmptyMedia({variant,...props}:ComponentProps<'span'>&{variant?:'default'|'icon'}){return <span data-slot="empty-icon" data-variant={variant} {...props}/>}
function EmptyContent(props:ComponentProps<'div'>){return <div data-slot="empty-content" {...props}/>}
export {Empty,EmptyHeader,EmptyTitle,EmptyDescription,EmptyMedia,EmptyContent};
