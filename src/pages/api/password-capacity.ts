import {passwordPoolStatus} from '../../lib/password-pool.mjs';
// The shared middleware requires an authenticated administrator for this API.
export const GET=()=>Response.json(passwordPoolStatus(),{headers:{'Cache-Control':'private, no-store'}});
