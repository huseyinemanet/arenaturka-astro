import type {APIContext} from 'astro';

export type ManagementContext = Pick<APIContext,'request'|'locals'|'redirect'> & Partial<Pick<APIContext,'cookies'>>;
export type ManagementActionInput = ManagementContext & {form:FormData; admin:NonNullable<App.Locals['admin']>; action:string; now:number};
