import type {AdminSession, MemberSession} from './lib/session-types';

declare global {
 namespace App {
  interface Locals {
   adminFieldSequence?: number;
   publicPath?: string;
   publicPolls?: ReturnType<typeof import('./lib/polls.mjs').publicPoll>[];
   admin?: AdminSession | null;
   member?: MemberSession | null;
  }
 }
}
