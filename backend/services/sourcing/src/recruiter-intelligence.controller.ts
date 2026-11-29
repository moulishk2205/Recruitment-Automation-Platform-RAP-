import { Body, Controller, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import {
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { RecruiterIntelligenceService } from './recruiter-intelligence.service';

class ParseJobDescriptionDto {
  @ApiProperty({ example: 'Senior Python Developer, Austin TX, 5+ years, FastAPI, PostgreSQL…' })
  @IsString()
  @MinLength(20)
  @MaxLength(20000)
  rawText!: string;
}

class CopilotQueryDto {
  @ApiProperty({ example: 'Why is this candidate ranked #1?' })
  @IsString()
  @MaxLength(1000)
  question!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
}

class InterviewFeedbackDto {
  @ApiPropertyOptional() @IsOptional() @IsString() interviewer?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() roundName?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() rating?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() technicalRating?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() communicationRating?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) comments?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() recommendation?: string;
}

class InterviewAnalyzeDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;

  @ApiPropertyOptional({ type: [InterviewFeedbackDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InterviewFeedbackDto)
  feedback?: InterviewFeedbackDto[];
}

const CHANNELS = ['EMAIL', 'SMS'] as const;
const PURPOSES = [
  'initial_outreach',
  'follow_up',
  'interview_invitation',
  'status_update',
  're_engagement',
  'rejection',
] as const;

class CommunicationDraftDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
  @ApiProperty({ enum: CHANNELS }) @IsEnum(CHANNELS) channel!: (typeof CHANNELS)[number];
  @ApiProperty({ enum: PURPOSES }) @IsEnum(PURPOSES) purpose!: (typeof PURPOSES)[number];
}

/**
 * Recruiter-facing AI intelligence (RAP §19, §21, §25).
 *
 * Every route is permission-gated and delegates to the AI service. When that
 * service is unconfigured the routes return 503 rather than a locally-assembled
 * answer — a fabricated Copilot reply is indistinguishable from a real one to
 * the recruiter reading it.
 */
@ApiTags('ai')
@ApiBearerAuth('access-token')
@Controller('ai')
export class RecruiterIntelligenceController {
  constructor(private readonly intelligence: RecruiterIntelligenceService) {}

  private assertConfigured(): void {
    if (!this.intelligence.configured) {
      throw new ServiceUnavailableException(
        'The AI service is not configured. Set AI_SERVICE_BASE_URL.',
      );
    }
  }

  @Post('requirements/parse')
  @RequirePermissions(Permission.REQUIREMENT_CREATE)
  @ApiOperation({
    summary: 'Extract requirement fields from a pasted job description',
    description:
      'Advisory pre-fill for the New requirement form. Saves nothing; the ' +
      'recruiter reviews every field before creating the requirement.',
  })
  async parseJobDescription(@Body() dto: ParseJobDescriptionDto) {
    this.assertConfigured();
    return this.intelligence.parseJobDescription(dto.rawText);
  }

  @Post('copilot')
  @RequirePermissions(Permission.AI_VIEW)
  @ApiOperation({ summary: 'Ask the recruiter Copilot (grounded in RAP data)' })
  async copilot(@Body() dto: CopilotQueryDto) {
    this.assertConfigured();
    return this.intelligence.copilot(dto.question, dto.requirementId, dto.candidateId);
  }

  @Post('interview/analyze')
  @RequirePermissions(Permission.INTERVIEW_READ)
  @ApiOperation({ summary: 'Interview intelligence for a candidate (advisory)' })
  async interview(@Body() dto: InterviewAnalyzeDto) {
    this.assertConfigured();
    return this.intelligence.interview(
      dto.candidateId,
      dto.requirementId,
      dto.feedback ?? [],
    );
  }

  @Post('communication/draft')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({
    summary: 'Generate a candidate message DRAFT (never sends)',
    description:
      'Returns a draft for recruiter review. Delivery is a separate, explicit ' +
      'action owned by the notifications service.',
  })
  async communication(@Body() dto: CommunicationDraftDto) {
    this.assertConfigured();

    /*
     * The JWT carries no display name, only id/email/roles. Rather than putting
     * an email address into candidate-facing copy — or inventing a name — the
     * signature is left out and the draft closes neutrally. The recruiter adds
     * their own sign-off when reviewing.
     */
    const draft = await this.intelligence.communicationDraft(
      dto.candidateId,
      dto.requirementId,
      dto.channel,
      dto.purpose,
    );

    // `sent: false` is explicit rather than implied. The recruiter's UI must be
    // able to state plainly that nothing has reached the candidate yet.
    return { ...draft, sent: false };
  }
}
