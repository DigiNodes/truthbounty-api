import { ConfigService } from '@nestjs/config';
import { BlockchainStateService, CursorAdvanceRequest } from './state.service';

describe('BlockchainStateService cursor authority', () => {
  const request: CursorAdvanceRequest = {
    scope: {
      chainId: '10',
      releaseId: 'release-a',
      projection: 'claims',
      deploymentBlock: 100,
      artifactChecksum: 'checksum-a',
    },
    height: 100,
    hash: 'block-100',
    finalizedHead: 100,
    checkpointProvenance: 'checkpoint-a',
  };

  it('rejects process-local cursor mutations by default', async () => {
    const service = new BlockchainStateService();
    await expect(service.advanceCursor(request)).rejects.toThrow(
      'use the durable BlockCursorService',
    );
    await expect(
      service.rollbackCursor({
        scope: request.scope,
        targetHeight: 100,
        targetHash: 'block-100',
        authorization: 'token',
        reason: 'test',
        operator: 'operator',
      }),
    ).rejects.toThrow('use the durable BlockCursorService');
    expect(service.getCursor(request.scope)).toBeNull();
  });

  it('retains conflict checks when the local cache is explicitly enabled', async () => {
    const config = new ConfigService({
      blockchain: { allowInMemoryCursorAuthority: true },
    });
    const service = new BlockchainStateService(config);
    await expect(service.advanceCursor(request)).resolves.toMatchObject({
      height: 100,
    });
    await expect(
      service.advanceCursor({ ...request, hash: 'conflicting-block' }),
    ).rejects.toThrow('hash disagreement');
    expect(service.getCursor(request.scope)?.hash).toBe('block-100');
  });
});
