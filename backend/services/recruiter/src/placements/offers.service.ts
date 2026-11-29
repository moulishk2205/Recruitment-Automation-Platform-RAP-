import { Inject, Injectable } from '@nestjs/common';
import { CandidateService, DocumentService, DocumentType } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import { NotificationService } from '@rap/notifications';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  generateId,
  NotificationType,
  OfferStatus,
  PaginatedResult,
  PipelineStage,
  reference,
  ResourceNotFoundException,
} from '@rap/shared';
import { PipelineService } from '../pipeline/pipeline.service';
import { Offer, offerStateMachine } from './domain/offer.entity';
import { FindOffersOptions, OFFER_REPOSITORY, OfferRepository } from './domain/placements.repository';
import { CreateOfferDto, OfferDecisionDto, OfferView, toOfferView } from './dto/offer.dto';
import { PlacementsService } from './placements.service';

/**
 * Offer lifecycle (RAP §5D, §7 rule 17). On acceptance it triggers the PSA/W-9
 * document workflow, creates a Placement (which schedules bi-weekly follow-ups),
 * and advances the pipeline entry to PLACED.
 */
@Injectable()
export class OffersService {
  private seq = 1000;

  constructor(
    @Inject(OFFER_REPOSITORY) private readonly repo: OfferRepository,
    private readonly candidates: CandidateService,
    private readonly requirements: RequirementService,
    private readonly documents: DocumentService,
    private readonly pipeline: PipelineService,
    private readonly placements: PlacementsService,
    private readonly notifications: NotificationService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(dto: CreateOfferDto, actor?: AuthenticatedActor): Promise<OfferView> {
    const candidate = await this.candidates.getEntity(dto.candidateId);
    const requirement = await this.requirements.getEntity(dto.requirementId);
    const now = new Date().toISOString();

    const offer: Offer = {
      id: generateId(),
      reference: reference('OFF', 2026, (this.seq += 1)),
      candidateId: candidate.id,
      candidateName: `${candidate.firstName} ${candidate.lastName}`,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      clientName: requirement.clientName,
      submissionId: dto.submissionId ?? null,
      pipelineEntryId: dto.pipelineEntryId ?? null,
      status: OfferStatus.EXTENDED,
      billRate: dto.billRate ?? null,
      payRate: dto.payRate ?? null,
      currency: dto.currency ?? 'USD',
      startDate: dto.startDate ?? null,
      location: dto.location ?? null,
      taxTerm: dto.taxTerm ?? null,
      createdById: actor?.id ?? null,
      decidedById: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.repo.create(offer);
    await this.audit.record({
      action: AuditAction.OFFER_CREATED,
      actorId: actor?.id ?? null,
      targetType: 'Offer',
      targetId: created.id,
      metadata: { candidateId: candidate.id, requirementId: requirement.id },
    });
    if (actor?.id) {
      await this.notifications
        .notify({
          userId: actor.id,
          type: NotificationType.OFFER_EXTENDED,
          title: 'Offer extended',
          message: `Offer ${created.reference} extended to ${created.candidateName} for ${created.requirementTitle}.`,
          data: { offerId: created.id },
        })
        .catch(() => undefined);
    }
    return toOfferView(created);
  }

  async list(options: FindOffersOptions): Promise<PaginatedResult<OfferView>> {
    const result = await this.repo.list(options);
    return { ...result, items: result.items.map(toOfferView) };
  }

  async getById(id: string): Promise<OfferView> {
    return toOfferView(await this.getEntityOrThrow(id));
  }

  async accept(id: string, dto: OfferDecisionDto, actor?: AuthenticatedActor): Promise<OfferView> {
    const offer = await this.getEntityOrThrow(id);
    offerStateMachine.assert(offer.status, OfferStatus.ACCEPTED);
    const updated = await this.repo.update(id, {
      status: OfferStatus.ACCEPTED,
      decidedById: actor?.id ?? null,
      decisionNote: dto.note ?? null,
    });

    // Rule 17: open PSA + W-9 document requirements on selection.
    const ownerType = offer.submissionId ? 'SUBMISSION' : 'CANDIDATE';
    const ownerId = offer.submissionId ?? offer.candidateId;
    await this.documents.registerRequired(ownerType, ownerId, DocumentType.PSA);
    await this.documents.registerRequired(ownerType, ownerId, DocumentType.W9);
    await this.audit.record({
      action: AuditAction.PSA_W9_WORKFLOW_TRIGGERED,
      actorId: actor?.id ?? null,
      targetType: 'Offer',
      targetId: id,
    });
    if (offer.createdById) {
      await this.notifications
        .notify({
          userId: offer.createdById,
          type: NotificationType.PSA_W9_REQUIRED,
          title: 'PSA + W-9 required',
          message: `${offer.candidateName} accepted the offer. Issue the PSA and collect a signed copy + W-9 within 24 hours.`,
          data: { offerId: id },
        })
        .catch(() => undefined);
    }

    // Create the placement (schedules bi-weekly follow-ups).
    const placement = await this.placements.createFromOffer(updated!, actor);

    // Advance the pipeline entry to PLACED (best-effort; may already be terminal).
    if (offer.pipelineEntryId) {
      await this.pipeline
        .transition(offer.pipelineEntryId, { stage: PipelineStage.PLACED }, actor)
        .catch(() => undefined);
    }

    await this.audit.record({
      action: AuditAction.OFFER_DECISION,
      actorId: actor?.id ?? null,
      targetType: 'Offer',
      targetId: id,
      metadata: { decision: 'ACCEPTED', placementId: placement.id },
    });
    return toOfferView(updated!);
  }

  async decline(id: string, dto: OfferDecisionDto, actor?: AuthenticatedActor): Promise<OfferView> {
    return this.decision(id, OfferStatus.DECLINED, dto, actor);
  }

  async rescind(id: string, dto: OfferDecisionDto, actor?: AuthenticatedActor): Promise<OfferView> {
    return this.decision(id, OfferStatus.RESCINDED, dto, actor);
  }

  private async decision(
    id: string,
    to: OfferStatus,
    dto: OfferDecisionDto,
    actor?: AuthenticatedActor,
  ): Promise<OfferView> {
    const offer = await this.getEntityOrThrow(id);
    offerStateMachine.assert(offer.status, to);
    const updated = await this.repo.update(id, {
      status: to,
      decidedById: actor?.id ?? null,
      decisionNote: dto.note ?? null,
    });
    await this.audit.record({
      action: AuditAction.OFFER_DECISION,
      actorId: actor?.id ?? null,
      targetType: 'Offer',
      targetId: id,
      metadata: { decision: to },
    });
    return toOfferView(updated!);
  }

  private async getEntityOrThrow(id: string): Promise<Offer> {
    const offer = await this.repo.findById(id);
    if (!offer) throw new ResourceNotFoundException('Offer', id);
    return offer;
  }
}
