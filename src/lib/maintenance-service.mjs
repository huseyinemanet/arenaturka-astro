import {db,DATA_DIR} from './db.mjs';
import {createMaintenance} from './maintenance.mjs';
import {originalMedia} from './media-cache.mjs';
import {clearSoftwareVersionCache} from './software-versions.mjs';
export const maintenance=createMaintenance({db,dataDir:DATA_DIR,clearCache:async()=>{
 await clearSoftwareVersionCache(DATA_DIR);originalMedia.clear();
}});
