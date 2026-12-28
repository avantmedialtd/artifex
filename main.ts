import { route } from './router.ts';
import { loadEnv } from './utils/env.ts';
import { installRequestLog } from './utils/request-log.ts';

// Log every HTTP request to the file AF_REQUEST_LOG names (off when unset).
// Before loadEnv(), so that only the real environment can name that file: a
// `.env` in a checkout the user does not trust must not choose where af writes.
installRequestLog();

// Load environment variables from .env in current working directory
loadEnv();

// Parse command-line arguments
const args = process.argv.slice(2);

// Route to appropriate command handler
const exitCode = await route(args);
process.exitCode = exitCode;
