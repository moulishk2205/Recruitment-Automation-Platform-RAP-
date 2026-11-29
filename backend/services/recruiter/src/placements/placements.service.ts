import { Inject, Injectable } from '@nestjs/common';
import { NotificationService } from '@rap/notifications';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  generateId,
  NotificationType,
  PaginatedResult,
  PlacementStatus,
  ResourceNotFoundException,
} from '@rap/shared';
import { Offer } from './domain/offer.entity';
import { Placement } from './domain/placement.entity';
import {
  FindPlacementsOptions,
  PLACEMENT_REPOSITORY,
  PlacementRepository,
} from './domain/placements.repository';
import { PlacementView, toPlacementView } from './dto/offer.dto';

const FOLLOW_UP_INTERVAL_DAYS = 14;
const FOLLOW_UP_COUNT = 6; // ~3 months of bi-weekly touchpoints

/**
 * Placements + bi-weekly follow-up scheduling (RAP §7 rule 18). Created when an
 * offer is accepted. Follow-up reminders are enqueued to apps/worker.
 */
@Injectable()
export class PlacementsService {
  constructor(
    @Inject(PLACEMENT_REPOSITORY) private readonly repo: PlacementRepository,
    private readonly notifications: NotificationService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async createFromOffer(offer: Offer, actor?: AuthenticatedActor): Promise<Placement> {
    const now = Date.now();
    const startDate = offer.startDate ?? new Date(now).toISOString();
    const firstFollowUp = new Date(now + FOLLOW_UP_INTERVAL_DAYS * 86_400_000).toISOString();
    const recruiterId = offer.createdById ?? actor?.id ?? null;

    const placement = await this.repo.create({
      id: generateId(),
      offerId: offer.id,
      candidateId: offer.candidateId,
      candidateName: offer.candidateName,
      requirementId: offer.requirementId,
      requirementTitle: offer.requirementTitle,
      clientName: offer.clientName,
      status: PlacementStatus.ACTIVE,
      startDate,
      endDate: null,
      billRate: offer.billRate,
      currency: offer.currency,
      nextFollowUpAt: firstFollowUp,
      followUps: [],
      recruiterId,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });

    await this.audit.record({
      action: AuditAction.PLACEMENT_CREATED,
      actorId: actor?.id ?? null,
      targetType: 'Placement',
      targetId: placement.id,
      metadata: { offerId: offer.id, candidateId: offer.candidateId },
    });

    // Schedule bi-weekly follow-up reminders (rule 18).
    if (recruiterId) {
      await this.notifications
        .notify({
          userId: recruiterId,
          type: NotificationType.PLACEMENT_CREATED,
          title: 'Candidate placed',
          message: `${placement.candidateName} placed on ${placement.requirementTitle}. Bi-weekly follow-ups scheduled.`,
          data: { placementId: placement.id },
        })
        .catch(() => undefined);

      for (let i = 1; i <= FOLLOW_UP_COUNT; i += 1) {
        const dueAt = new Date(now + i * FOLLOW_UP_INTERVAL_DAYS * 86_400_000).toISOString();
        await this.notifications
          .scheduleReminder({
            userId: recruiterId,
            type: NotificationType.PLACEMENT_FOLLOW_UP,
            title: 'Bi-weekly placement follow-up due',
            message: `Follow up with ${placement.candidateName} (placed on ${placement.requirementTitle}) and log the call.`,
            dueAt,
            data: { placementId: placement.id, sequence: i },
          })
          .catch(() => undefined);
      }
      await this.audit.record({
        action: AuditAction.PLACEMENT_FOLLOW_UP_SCHEDULED,
        actorId: actor?.id ?? null,
        targetType: 'Placement',
        targetId: placement.id,
        metadata: { count: FOLLOW_UP_COUNT, intervalDays: FOLLOW_UP_INTERVAL_DAYS },
      });
    }

    return placement;
  }

  async list(options: FindPlacementsOptions): Promise<PaginatedResult<PlacementView>> {
    const result = await this.repo.list(options);
    return { ...result, items: result.items.map(toPlacementView) };
  }

  async getById(id: string): Promise<PlacementView> {
    return toPlacementView(await this.getEntityOrThrow(id));
  }

  async logFollowUp(id: string, note: string, actor?: AuthenticatedActor): Promise<PlacementView> {
    const placement = await this.getEntityOrThrow(id);
    const now = Date.now();
    const updated = await this.repo.update(id, {
      followUps: [
        ...placement.followUps,
        { id: generateId(), at: new Date(now).toISOString(), byId: actor?.id ?? null, note },
      ],
      nextFollowUpAt: new Date(now + FOLLOW_UP_INTERVAL_DAYS * 86_400_000).toISOString(),
    });
    await this.audit.record({
      action: AuditAction.PLACEMENT_FOLLOW_UP_SCHEDULED,
      actorId: actor?.id ?? null,
      targetType: 'Placement',
      targetId: id,
      metadata: { logged: true },
    });
    return toPlacementView(updated!);
  }

  private async getEntityOrThrow(id: string): Promise<Placement> {
    const placement = await this.repo.findById(id);
    if (!placement) throw new ResourceNotFoundException('Placement', id);
    return placement;
  }
}
