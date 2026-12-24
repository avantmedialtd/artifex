// Runs before every test file (vitest `setupFiles`).
//
// Points the credentials file lookup (utils/credentials.ts) at a directory
// that does not exist, so that no test reads a developer's real
// ~/.config/artifex/credentials.env and the environment-based tests keep
// testing the environment. Tests of the file itself set AF_CREDENTIALS_FILE.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.XDG_CONFIG_HOME = join(tmpdir(), `af-test-no-config-${process.pid}`);
delete process.env.AF_CREDENTIALS_FILE;
