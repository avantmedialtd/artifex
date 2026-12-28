import { route } from './router.ts';
import { loadEnv } from './utils/env.ts';
import { installRequestLog } from './utils/request-log.ts';

// Log every HTTP request to the file AF_REQUEST_LOG names (off when unset).
// Only the real environment may name that file: a `.env` in a checkout the user
// does not trust must not choose where af writes. So this runs before
// loadEnv(), and the `af` launcher pins the variable before Bun reads `.env`
// by itself. Running `bun main.ts` directly skips the launcher's half.
installRequestLog();

// Load environment variables from .env in current working directory
loadEnv();

// Parse command-line arguments
const args = process.argv.slice(2);

// Route to appropriate command handler
const exitCode = await route(args);
process.exitCode = exitCode;
