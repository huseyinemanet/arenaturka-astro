import type {CategoryRow,MemberRow,PostWithAuthor,PostCard,TagRow} from './db-types';
import type {MemberSession} from './session-types';

// Type-only contracts. SQL loading and request authorization remain at their current owners.
export type ResponsiveVariant='desktop'|'tablet'|'mobile';
export type PageCapabilities={commentForm:boolean;newsFeed:boolean;video:boolean};
export type AnalyticsContext={
 type?:'post'|'category'|'search';post_id?:number;category_id?:number;page?:number;
 search_term?:string;result_count?:number;search_type?:'tags'|'posts';
};
export type SiteProps={title?:string;description?:string;article?:boolean;seoPost?:PostWithAuthor;analytics?:AnalyticsContext;pollSidebar?:boolean;capabilities?:PageCapabilities};
export type BaseLayoutProps={
 fontLoading?:string;
 title:string;robots:string;management?:boolean;skipTo?:string;toaster?:boolean;
};
export type ManagementFrame={before:string;after:string};
export type ArticlePageProps={slug:string;page?:number};
export type InfoPageProps={slug:string};

// Raw content and HTML template values are different boundaries. These fields are
// escaped for the imported templates; do not feed them into Astro's text escaping twice.
export type PostTemplateSource=Pick<PostWithAuthor,'title'|'slug'|'content'|'author'|'author_id'|'created_at'> &
 Partial<Pick<PostWithAuthor,'id'|'excerpt'|'cover'|'category'|'author_login'|'comment_count'>> & {card_summary?:string};
export type PostTemplateValues=Record<
 'url'|'title'|'cover'|'cover_alt'|'cover_caption'|'category'|'excerpt'|'author'|'author_url'|
 'avatar'|'initials'|'role'|'date'|'date_title'|'date_iso'|'reading_time'|'word_count',string>;
export type CommentEntry={
 id:number;post_id:number;author_id:number|null;author_name:string;content:string;created_at:number;
 status:'approved'|'hidden'|'pending';source_hash:string|null;origin:'source'|'guest';
};
// Request-local session data is for the server render only, not an island's serialized props.
export type ArticleRenderModel={
 sidebar?:import('./article-sidebar').ArticleSidebar;post:PostWithAuthor;next?:PostCard;related:PostCard[];talking?:(PostCard & {recent_comments:number})[];comments:CommentEntry[];page?:number;member?:MemberSession|null;
 availability?:ReturnType<typeof import('./site-settings.mjs').commentAvailability>;
};
export type HomeRenderModel={
 sidebar?:import('./article-sidebar').ArticleSidebar;
 featured?:PostTemplateSource[];featuredGroups?:{key:string;title:string;posts:PostTemplateSource[]}[];title?:string;prefix?:string;content?:string;more?:boolean;pagination?:string;
};
export type NativeRenderOptions=HomeRenderModel & Partial<ArticleRenderModel> & {contentOnlyOnce?:boolean};
export type PublicRoute={
 kind:'post'|'info'|'author'|'tag'|'tag-directory'|'archive';page:number;base?:string;slug?:string;
 q?:string;letter?:string;title?:string;category?:CategoryRow;categories?:CategoryRow[];
 tab?:'posts'|'comments';author?:Pick<MemberRow,'id'|'login'|'display_name'>;tag?:TagRow;
};
export type ArchiveRenderResult={title:string;total:number;html:string};

// API/picker DTO: no filesystem paths, upload credentials or database-only fields.
export type MediaItem={id:number;name:string;alt:string;title?:string;caption?:string;url:string;thumbnail:string};

/** Prepared archive data. The renderer retains the existing theme composition. */
export type PublicArchiveModel = {
 route: PublicRoute;
 limit: number;
 total: number;
 posts?: PostCard[];
 comments?: {id:number;content:string;created_at:number;post_title:string;slug:string;comment_rank:number}[];
 profileCounts?: {posts:number;comments:number};
 tags?: (TagRow & {count:number})[];
 level?: ReturnType<typeof import('./member-groups.mjs').memberLevels> extends Map<number,infer Level> ? Level : never;
};

/** Native server composition. Rich HTML remains separate from raw text values. */
export type NativeChromeData={latest:Pick<PostWithAuthor,'slug'|'title'>[];pages:{slug:string;title:string}[];values:Record<string,string>;submenu?:{key:string;label:string;href:string;cls:string}[]};
export type NativeFrameProps={sidebar?:import('./article-sidebar').ArticleSidebar;values:Record<string,string>;chrome:NativeChromeData;next?:PostTemplateSource;featured?:PostTemplateSource[];featuredGroups?:{key:string;title:string;posts:PostTemplateSource[]}[];related?:(PostTemplateSource & {recommendation_reason?:string})[];talking?:(PostTemplateSource & {recent_comments:number})[];games?:Record<string,string>[];cheats?:PostTemplateSource[];management?:boolean;priorityPost?:PostTemplateSource};
export type NativeCardKind='row'|'feature0'|'feature1'|'feature2'|'feature3'|'feature4'|'cheat'|'related0'|'related1'|'related2';
export type NativeCardProps={post:PostTemplateSource;kind?:NativeCardKind;heading?:'h2'|'h3';priority?:boolean};
