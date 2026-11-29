import { Module } from '@nestjs/common';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { AiSourcingModule, SourcingModule } from '@rap/sourcing';
import { RequirementWorkspaceController } from './requirement-workspace.controller';
import { RequirementWorkspaceService } from './requirement-workspace.service';

/**
 * Requirement-centric recruiter workspace (recruiter workflow v2). App-level
 * composition of Requirement + Candidate + AI-sourcing, exposing the
 * `/requirements/:reqId/...` scoped API. No new top-level service folder — the
 * domain code lives in the existing services; this only wires them.
 */
@Module({
  // SourcingModule supplies CandidateImportService (recruiter URL imports).
  imports: [EmployerModule, CandidateModule, AiSourcingModule, SourcingModule],
  controllers: [RequirementWorkspaceController],
  providers: [RequirementWorkspaceService],
})
export class RequirementWorkspaceModule {}
