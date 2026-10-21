import type {MediaItem} from './render-models';
export type AlbumUsage={kind:'post'|'page';id:number;title:string;status:string;current:number;history:number;thumbnail?:string};
export type Album={id:string;name:string;version:number;created_at:number;updated_at:number;items:MediaItem[];usage:AlbumUsage[]};
export type AlbumSummary=Omit<Album,'usage'> & {count:number;usage_count:number;cover:string;preview:string};
