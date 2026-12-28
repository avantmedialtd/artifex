import { route } from './router.ts';
import { loadEnv } from './utils/env.ts';
import { installRequestLog } from './utils/request-log.ts';

// Load environment variables from .env in current working directory
loadEnv();

// Log every HTTP request to the file AF_REQUEST_LOG names (off when unset)
installRequestLog();

// Parse command-line arguments
const args = process.argv.slice(2);

// Route to appropriate command handler
const exitCode = await route(args);
process.exitCode = exitCode;
