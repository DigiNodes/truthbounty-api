import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { In, Repository } from 'typeorm';
import { SupportRequestService } from './support.service';
import { SupportEncryptionService } from './support-encryption.service';
import { SupportRequest } from './entities/support-request.entity';
import { CreateSupportRequestDto } from './dto/create-support-request.dto';

describe('SupportRequestService', () => {
  let service: SupportRequestService;
  let repository: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
    remove: jest.Mock;
  };
  const supportStaff = { user: { id: 'staff-1', role: 'admin' } };
  const dto: CreateSupportRequestDto = {
    category: 'bug',
    contact: 'user@example.com',
    description: 'The app crashes after I submit evidence for a claim.',
    release: 'v1.2.3',
    diagnostics: ['requestId: abc123'],
  };

  beforeEach(() => {
    repository = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((value) => ({
        ...value,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      save: jest.fn(async (value) => value),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      remove: jest.fn(async (value) => value),
    };
    const encryption = new SupportEncryptionService(
      new ConfigService({
        SUPPORT_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      }),
    );
    service = new SupportRequestService(
      repository as unknown as Repository<SupportRequest>,
      encryption,
    );
  });

  it('accepts a safe request and persists encrypted contact and description', async () => {
    const result = await service.createSupportRequest(dto);
    expect(result).toMatchObject({ status: 'submitted', duplicate: false });
    expect(result.reference).toBeTruthy();
    expect(result).not.toHaveProperty('contact');
    expect(result).not.toHaveProperty('description');
    expect(result).not.toHaveProperty('diagnostics');
    const stored = repository.save.mock.calls[0][0];
    expect(stored.encryptedContact).not.toContain(dto.contact);
    expect(stored.encryptedDescription).not.toContain(dto.description);
    repository.findOne.mockResolvedValue(stored);
    await expect(
      service.getSupportRequest(stored.id, supportStaff),
    ).resolves.toMatchObject({
      contact: dto.contact,
      description: dto.description,
    });
  });

  it('rejects secrets before persistence', async () => {
    await expect(
      service.createSupportRequest({
        ...dto,
        description: 'My wallet private key is private material',
      }),
    ).rejects.toThrow(/private key|secret|sensitive/i);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('rejects invalid categories before persistence', async () => {
    await expect(
      service.createSupportRequest({ ...dto, category: 'invalid' as never }),
    ).rejects.toThrow('Invalid support category');
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('returns the original reference for duplicate submissions', async () => {
    const first = await service.createSupportRequest(dto);
    repository.findOne.mockResolvedValue(repository.save.mock.calls[0][0]);
    const second = await service.createSupportRequest(dto);
    expect(second).toEqual({
      reference: first.reference,
      status: 'duplicate',
      duplicate: true,
    });
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('deletes only expired records selected by the retention query', async () => {
    repository.find.mockResolvedValue([
      { id: 'expired-id', reference: 'SUP-expired' },
    ]);
    await expect(service.cleanupExpiredSupportRequests()).resolves.toEqual([
      'expired-id',
    ]);
    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          expiresAt: expect.anything(),
          status: 'submitted',
        }),
      }),
    );
    expect(repository.delete).toHaveBeenCalledWith({ id: In(['expired-id']) });
  });

  it('requires staff authorization at the service boundary', async () => {
    await expect(
      service.listSupportRequests(undefined as never),
    ).rejects.toThrow('Support staff access required');
    const contributor = { user: { role: 'contributor' } };
    await expect(service.getSupportRequest('id', contributor)).rejects.toThrow(
      'Support staff access required',
    );
    await expect(
      service.deleteSupportRequest('id', contributor),
    ).rejects.toThrow('Support staff access required');
    expect(repository.find).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('allows staff to retrieve and delete retained requests', async () => {
    await service.createSupportRequest(dto);
    const stored = repository.save.mock.calls[0][0];
    repository.find.mockResolvedValue([stored]);
    repository.findOne.mockResolvedValue(stored);
    const [record] = await service.listSupportRequests(supportStaff);
    await expect(
      service.getSupportRequest(record.id, supportStaff),
    ).resolves.toEqual(record);
    await expect(
      service.deleteSupportRequest(record.id, supportStaff),
    ).resolves.toBe(true);
    expect(repository.remove).toHaveBeenCalledWith(stored);
    repository.findOne.mockResolvedValue(null);
    await expect(
      service.getSupportRequest(record.id, supportStaff),
    ).resolves.toBeUndefined();
  });
});
