import { access, stat } from 'node:fs/promises';

export interface RestoreDrillOptions {
  backupFile: string;
  targetDatabaseUrl: string;
  targetRedisUrl: string;
  productionDatabaseUrl?: string;
  productionRedisUrl?: string;
}

export interface RestoreDrillDependencies {
  fileAccess?: typeof access;
  fileStat?: typeof stat;
  runCommand?: (command: string, args: string[]) => Promise<void>;
  connectRedis?: (
    url: string,
  ) => Promise<{ flushdb: () => Promise<string>; quit: () => Promise<string> }>;
}

export function parseRestoreDrillArgs(
  args: string[],
  env = process.env,
): RestoreDrillOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('--')) {
      throw new Error(`Unexpected argument: ${argument}`);
    }
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for ${argument}`);
    }
    values.set(argument.slice(2), value);
    index += 1;
  }

  const backupFile = values.get('file');
  const targetDatabaseUrl =
    values.get('target-url') ?? env.RESTORE_DRILL_DATABASE_URL;
  const targetRedisUrl = values.get('redis-url') ?? env.RESTORE_DRILL_REDIS_URL;
  if (!backupFile || !targetDatabaseUrl || !targetRedisUrl) {
    throw new Error(
      'Usage: --file <backup.dump> --target-url <isolated PostgreSQL URL> --redis-url <isolated Redis URL>',
    );
  }

  return {
    backupFile,
    targetDatabaseUrl,
    targetRedisUrl,
    productionDatabaseUrl: env.DATABASE_URL,
    productionRedisUrl: env.REDIS_URL,
  };
}

/**
 * The restore drill is intentionally disabled.
 *
 * The previous implementation could run pg_restore with --clean and issue
 * Redis FLUSHDB. Its target checks were insufficient: URL equality alone
 * does not reliably establish database/Redis isolation, and the separate
 * RestoreDrillGuard was not enforced by the execution path.
 *
 * Do not reintroduce destructive operations here until a separately reviewed
 * implementation validates canonical target identities, environment
 * boundaries, target emptiness, and an explicit operator confirmation at the
 * point of execution.
 */
export async function runRestoreDrill(
  _options: RestoreDrillOptions,
  _dependencies: RestoreDrillDependencies = {},
): Promise<void> {
  throw new Error(
    'Restore drill execution is disabled for security reasons. ' +
      'No database restore or Redis flush operation was performed.',
  );
}

async function main(): Promise<void> {
  throw new Error(
    'Restore drill execution is disabled for security reasons. ' +
      'Do not invoke pg_restore or Redis FLUSHDB from this repository.',
  );
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      `Restore drill failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
