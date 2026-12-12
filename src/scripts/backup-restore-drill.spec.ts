import {
  parseRestoreDrillArgs,
  runRestoreDrill,
} from './backup-restore-drill';

describe('backup and restore drill', () => {
  it('requires a backup artifact and explicit database and Redis targets', () => {
    expect(() => parseRestoreDrillArgs([], {})).toThrow('Usage:');
  });

  it('parses explicit target arguments without executing them', () => {
    expect(
      parseRestoreDrillArgs([
        '--file', 'backup.dump',
        '--target-url', 'postgresql://localhost/drill',
        '--redis-url', 'redis://localhost:6379/1',
      ], {}),
    ).toMatchObject({
      backupFile: 'backup.dump',
      targetDatabaseUrl: 'postgresql://localhost/drill',
      targetRedisUrl: 'redis://localhost:6379/1',
    });
  });

  it('fails closed before invoking any destructive dependency', async () => {
    const fileAccess = jest.fn();
    const fileStat = jest.fn();
    const runCommand = jest.fn();
    const connectRedis = jest.fn();

    await expect(
      runRestoreDrill(
        {
          backupFile: 'backup.dump',
          targetDatabaseUrl: 'postgresql://localhost/drill',
          targetRedisUrl: 'redis://localhost:6379/1',
        },
        { fileAccess, fileStat, runCommand, connectRedis },
      ),
    ).rejects.toThrow('disabled for security reasons');

    expect(fileAccess).not.toHaveBeenCalled();
    expect(fileStat).not.toHaveBeenCalled();
    expect(runCommand).not.toHaveBeenCalled();
    expect(connectRedis).not.toHaveBeenCalled();
  });

  it('fails closed even when supplied targets match production URLs', async () => {
    await expect(
      runRestoreDrill({
        backupFile: 'backup.dump',
        targetDatabaseUrl: 'postgresql://localhost/drill',
        targetRedisUrl: 'redis://localhost:6379/1',
        productionDatabaseUrl: 'postgresql://localhost/drill',
        productionRedisUrl: 'redis://localhost:6379/1',
      }),
    ).rejects.toThrow('disabled for security reasons');
  });
});
