import { Module } from '@nestjs/common';
import { InterviewModule } from './interviews/interview.module';
import { PipelineModule } from './pipeline/pipeline.module';
import { PlacementsModule } from './placements/placements.module';
import { RecruiterProfileModule } from './profile/recruiter-profile.module';
import { SubmissionModule } from './submissions/submission.module';
import { OutreachModule } from './outreach/outreach.module';

/**
 * Recruiter domain aggregator (RAP §5C): profile/dashboard/performance,
 * pipeline, interviews, the submission workflow, and offers/placements.
 */
@Module({
  imports: [
    PipelineModule,
    RecruiterProfileModule,
    InterviewModule,
    SubmissionModule,
    PlacementsModule,
    OutreachModule,
  ],
  exports: [
    PipelineModule,
    RecruiterProfileModule,
    InterviewModule,
    SubmissionModule,
    PlacementsModule,
  ],
})
export class RecruiterModule {}
