import { PrismaTicketRepository, PrismaKbRepository } from '@rap/persistence';
import { repositoryProvider } from '@rap/persistence/repository-provider';
import { Module } from '@nestjs/common';
import { InMemoryTicketRepository, TICKET_REPOSITORY } from './domain/ticket.entity';
import { InMemoryKbRepository, KB_REPOSITORY } from './kb/kb-article.entity';
import { KbController } from './kb/kb.controller';
import { KbService } from './kb/kb.service';
import { SupportController, SupportMetricsController } from './support.controller';
import { SupportService } from './support.service';

/** Support domain (RAP §5, BRD Support portal): tickets + knowledge base / FAQ. */
@Module({
  controllers: [SupportController, SupportMetricsController, KbController],
  providers: [
    SupportService,
    KbService,
    repositoryProvider(TICKET_REPOSITORY, InMemoryTicketRepository, PrismaTicketRepository),
    repositoryProvider(KB_REPOSITORY, InMemoryKbRepository, PrismaKbRepository),
  ],
  exports: [SupportService, KbService],
})
export class SupportModule {}
