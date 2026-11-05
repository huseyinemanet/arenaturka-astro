import type {AdminSession, MemberSession} from './lib/session-types';

declare global {
 namespace App {
  interface Locals {
   htmlCacheHasPolls?: boolean;
   htmlCacheCandidate?: boolean;
   htmlCacheArticle?: boolean;
   adminFieldSequence?: number;
   publicPath?: string;
   publicPolls?: ReturnType<typeof import('./lib/polls.mjs').publicPoll>[];
   admin?: AdminSession | null;
   member?: MemberSession | null;
  }
 }
}
