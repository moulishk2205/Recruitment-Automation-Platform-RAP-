import { AuditRecorder, InvalidStateTransitionException } from '@rap/shared';
import { InMemoryRequirementRepository } from './adapters/in-memory-requirement.repository';
import { RequirementService } from './requirement.service';

describe('RequirementService lifecycle', () => {
  let service: RequirementService;
  let audit: { record: jest.Mock };

  beforeEach(() => {
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new RequirementService(new InMemoryRequirementRepository(), audit as unknown as AuditRecorder);
  });

  /** Test fixture: an OPEN requirement created through the service. */
  const openRequirement = async (): Promise<string> =>
    (
      await service.create({
        title: 'Data Engineer',
        clientName: 'Fixture Client',
        location: 'Remote',
        openImmediately: true,
      } as never)
    ).id;

  it('creates a requirement with a generated reference', async () => {
    const created = await service.create({
      title: 'Backend Engineer',
      clientName: 'HCL',
      location: 'Remote',
    } as never);
    expect(created.reference).toMatch(/^RQ-\d{2}-\d{7}$/);
    expect(created.title).toBe('Backend Engineer');
  });

  it('assigns then accepts an open requirement (OPEN → ASSIGNED → ACCEPTED)', async () => {
    const id = await openRequirement();
    // `status` is the FE-projected value; `domainStatus` carries the rich state.
    const assigned = await service.assignRecruiter(id, 'usr-recruiter');
    expect(assigned.domainStatus).toBe('ASSIGNED');
    const accepted = await service.accept(id);
    expect(accepted.domainStatus).toBe('ACCEPTED');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REQUIREMENT_ASSIGNED' }),
    );
  });

  it('closes a sourcing requirement (SOURCING → CLOSED)', async () => {
    const id = await openRequirement();
    await service.assignRecruiter(id, 'usr-recruiter');
    await service.accept(id);
    const sourcing = await service.startSourcing(id);
    expect(sourcing.domainStatus).toBe('SOURCING');
    const closed = await service.close(id);
    expect(closed.domainStatus).toBe('CLOSED');
  });

  it('rejects an illegal transition (ACCEPTED → CLOSED)', async () => {
    const id = await openRequirement();
    await service.assignRecruiter(id, 'usr-recruiter');
    await service.accept(id);
    await expect(service.close(id)).rejects.toBeInstanceOf(InvalidStateTransitionException);
  });
});
