// Compatibility entrypoint; requires an explicit --from-host argument.
import {runOriginMigration} from './rebase-stored-host.mjs';
await runOriginMigration();
