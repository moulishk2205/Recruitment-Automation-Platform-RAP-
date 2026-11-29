import { DocumentType } from '@rap/candidate';
import { AuditRecorder } from '@rap/shared';
import { InMemoryOfferRepository } from './adapters/in-memory-placements.repository';
import { OffersService } from './offers.service';

describe('OffersService — rule 17 (PSA/W-9 + placement on acceptance)', () => {
  let service: OffersService;
  let documents: { registerRequired: jest.Mock };
  let placements: { createFromOffer: jest.Mock };
  let pipeline: { transition: jest.Mock };
  let notifications: { notify: jest.Mock };

  beforeEach(() => {
    documents = { registerRequired: jest.fn().mockResolvedValue({ id: 'doc' }) };
    placements = { createFromOffer: jest.fn().mockResolvedValue({ id: 'plc-1' }) };
    pipeline = { transition: jest.fn().mockResolvedValue(undefined) };
    notifications = { notify: jest.fn().mockResolvedValue(undefined) };

    const candidates = {
      getEntity: jest.fn().mockResolvedValue({ id: 'cand-1', firstName: 'Arjun', lastName: 'Rao' }),
    };
    const requirements = {
      getEntity: jest.fn().mockResolvedValue({ id: 'req-1', title: 'Senior Java', clientName: 'HCL' }),
    };
    const audit: AuditRecorder = { record: jest.fn().mockResolvedValue(undefined) };

    service = new OffersService(
      new InMemoryOfferRepository(),
      candidates as never,
      requirements as never,
      documents as never,
      pipeline as never,
      placements as never,
      notifications as never,
      audit,
    );
  });

  it('extends an offer in EXTENDED status', async () => {
    const offer = await service.create({ candidateId: 'cand-1', requirementId: 'req-1' } as never, {
      id: 'usr-am',
    });
    expect(offer.status).toBe('EXTENDED');
    expect(offer.reference).toMatch(/^OFF-/);
  });

  it('on acceptance: opens PSA + W-9, creates a placement, and advances the pipeline', async () => {
    const offer = await service.create(
      { candidateId: 'cand-1', requirementId: 'req-1', pipelineEntryId: 'pe-1' } as never,
      { id: 'usr-am' },
    );
    const accepted = await service.accept(offer.id, {}, { id: 'usr-am' });

    expect(accepted.status).toBe('ACCEPTED');
    const registeredTypes = documents.registerRequired.mock.calls.map((c) => c[2]);
    expect(registeredTypes).toEqual(expect.arrayContaining([DocumentType.PSA, DocumentType.W9]));
    expect(placements.createFromOffer).toHaveBeenCalledTimes(1);
    expect(pipeline.transition).toHaveBeenCalledWith(
      'pe-1',
      expect.objectContaining({ stage: 'PLACED' }),
      expect.anything(),
    );
  });

  it('rejects declining an already-accepted offer (illegal transition)', async () => {
    const offer = await service.create({ candidateId: 'cand-1', requirementId: 'req-1' } as never, {
      id: 'usr-am',
    });
    await service.accept(offer.id, {}, { id: 'usr-am' });
    // ACCEPTED is terminal → declining is an illegal transition.
    await expect(service.decline(offer.id, {}, { id: 'usr-am' })).rejects.toBeDefined();
  });
});
