import { RedisService } from './redis.service';

describe('RedisService atomic authentication operations', () => {
  const service = new RedisService({ get: jest.fn() } as any);

  it('fails closed without a ready connection', async () => {
    (service as any).client = null;
    (service as any).isConnected = false;
    await expect(service.eval('return 1', 0)).rejects.toThrow(
      'Redis unavailable',
    );
  });

  it('forwards the script and arguments as one operation', async () => {
    const evalCommand = jest.fn().mockResolvedValue(1);
    (service as any).client = { eval: evalCommand };
    (service as any).isConnected = true;
    await expect(
      service.eval('return ARGV[1]', 1, 'nonce-key', 'value'),
    ).resolves.toBe(1);
    expect(evalCommand).toHaveBeenCalledWith(
      'return ARGV[1]',
      1,
      'nonce-key',
      'value',
    );
  });

  it('propagates command failures to authentication callers', async () => {
    (service as any).client = {
      eval: jest.fn().mockRejectedValue(new Error('offline')),
    };
    (service as any).isConnected = true;
    await expect(service.eval('return 1', 0)).rejects.toThrow('offline');
  });
});

describe('RedisService cursor scans', () => {
  const service = new RedisService({ get: jest.fn() } as any);

  it('returns the continuation cursor without losing matching keys', async () => {
    const scan = jest.fn().mockResolvedValue(['12', ['cache:one']]);
    (service as any).client = { scan };
    (service as any).isConnected = true;
    await expect(
      service.scan('0', { match: 'cache:*', count: 100 }),
    ).resolves.toEqual({
      cursor: '12',
      keys: ['cache:one'],
    });
    expect(scan).toHaveBeenCalledWith('0', 'MATCH', 'cache:*', 'COUNT', 100);
  });

  it('rejects unavailable Redis rather than reporting an empty scan', async () => {
    (service as any).client = null;
    (service as any).isConnected = false;
    await expect(service.scan('0', { match: '*', count: 100 })).rejects.toThrow(
      'Redis unavailable',
    );
  });

  it.each([
    ['invalid', 1],
    ['0', 0],
    ['0', 1.5],
  ])('rejects invalid cursor/count %s/%s', async (cursor, count) => {
    const scan = jest.fn();
    (service as any).client = { scan };
    (service as any).isConnected = true;
    await expect(
      service.scan(String(cursor), { match: '*', count: Number(count) }),
    ).rejects.toThrow('Invalid Redis scan options');
    expect(scan).not.toHaveBeenCalled();
  });
});

describe('RedisService.setnx semantics (PREWAVE-BE-128)', () => {
  const service = new RedisService({ get: jest.fn() } as any);

  it('returns false when Redis is not connected', async () => {
    (service as any).client = null;
    (service as any).isConnected = false;

    await expect(service.setnx('key', 'value', 60)).resolves.toBe(false);
  });

  it('returns false when Redis rejects the command', async () => {
    (service as any).client = {
      set: jest.fn().mockRejectedValue(new Error('connection reset')),
    };
    (service as any).isConnected = true;

    await expect(service.setnx('key', 'value', 60)).resolves.toBe(false);
  });

  it('returns true only when Redis confirms a new key', async () => {
    (service as any).client = { set: jest.fn().mockResolvedValue('OK') };
    (service as any).isConnected = true;

    await expect(service.setnx('key', 'value', 60)).resolves.toBe(true);
  });
});
