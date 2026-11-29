import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { MAX_RECIPIENTS } from './outreach.service';

export class MailSettingsDto {
  @ApiProperty({ example: 'Riya Recruiter' }) @IsString() @MinLength(1) @MaxLength(120) fromName!: string;
  @ApiProperty({ example: 'riya@company.com' }) @IsEmail() fromEmail!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((o: MailSettingsDto) => !!o.replyTo)
  @IsEmail()
  replyTo?: string | null;
  @ApiProperty({ example: 'smtp.gmail.com' }) @IsString() @MinLength(1) @MaxLength(255) smtpHost!: string;
  @ApiProperty({ example: 465 }) @IsInt() @Min(1) @Max(65535) smtpPort!: number;
  @ApiProperty({ example: true }) @IsBoolean() smtpSecure!: boolean;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(255) smtpUser!: string;
  @ApiPropertyOptional({ description: 'Omit or leave empty to keep the saved password.' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  smtpPassword?: string;
}

export class EmailTemplateDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(20000) body!: string;
}

export class OutreachRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() templateId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) body?: string;
  @ApiProperty({ type: [String], maxItems: MAX_RECIPIENTS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECIPIENTS)
  @IsString({ each: true })
  candidateIds!: string[];
  @ApiPropertyOptional({ description: 'Public RQ id or UUID' }) @IsOptional() @IsString() requirementId?: string;
}

export class OutreachSendDto extends OutreachRequestDto {
  @ApiProperty({ description: 'Same key on a retried request returns the original result instead of re-sending.' })
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class OutreachHistoryQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
}
