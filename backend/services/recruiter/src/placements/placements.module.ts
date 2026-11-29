import { PrismaOfferRepository, PrismaPlacementRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { CandidateModule, DocumentModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { PipelineModule } from '../pipeline/pipeline.module';
import { InMemoryOfferRepository, InMemoryPlacementRepository } from './adapters/in-memory-placements.repository';
import { OFFER_REPOSITORY, PLACEMENT_REPOSITORY } from './domain/placements.repository';
import { OffersController } from './offers.controller';
import { OffersService } from './offers.service';
import { PlacementsController } from './placements.controller';
import { PlacementsService } from './placements.service';

/**
 * Offers + placements (RAP §7 rules 17 & 18). Depends on Candidate/Document
 * (PSA/W-9 workflow), Employer (requirement denormalisation), and Pipeline
 * (advance to PLACED). NotificationService + audit are global.
 */
@Module({
  imports: [CandidateModule, DocumentModule, EmployerModule, PipelineModule],
  controllers: [OffersController, PlacementsController],
  providers: [
    OffersService,
    PlacementsService,
    repositoryProvider(OFFER_REPOSITORY, InMemoryOfferRepository, PrismaOfferRepository),
    repositoryProvider(PLACEMENT_REPOSITORY, InMemoryPlacementRepository, PrismaPlacementRepository),
  ],
  exports: [OffersService, PlacementsService],
})
export class PlacementsModule {}
