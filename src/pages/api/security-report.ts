import {acceptSecurityReport} from '../../lib/security-headers.mjs';
import type {APIRoute} from 'astro';
export const POST:APIRoute=({request})=>acceptSecurityReport(request);
