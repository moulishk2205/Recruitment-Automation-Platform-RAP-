import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { DocumentStatus, Permission } from '@rap/shared';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { DocumentType } from './document.entity';
import { DocumentService } from './document.service';

class InitiateUploadDto {
  @ApiProperty({ enum: ['CANDIDATE', 'SUBMISSION'] })
  @IsEnum(['CANDIDATE', 'SUBMISSION'])
  ownerType!: 'CANDIDATE' | 'SUBMISSION';

  @ApiProperty() @IsString() ownerId!: string;
  @ApiProperty({ enum: DocumentType }) @IsEnum(DocumentType) type!: DocumentType;
  @ApiProperty() @IsString() fileName!: string;
  @ApiProperty({ default: 'application/pdf' }) @IsString() contentType!: string;
}

class ExpireDto {
  @ApiPropertyOptional() @IsOptional() @IsString() expiresAt?: string;
}

@ApiTags('documents')
@ApiBearerAuth('access-token')
@Controller('documents')
export class DocumentController {
  constructor(private readonly documents: DocumentService) {}

  @Post('initiate-upload')
  @RequirePermissions(Permission.DOCUMENT_UPLOAD)
  @ApiOperation({ summary: 'Initiate an upload; returns metadata + a storage upload target' })
  initiate(@Body() dto: InitiateUploadDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.documents.initiateUpload(dto, actor);
  }

  @Post(':id/complete')
  @RequirePermissions(Permission.DOCUMENT_UPLOAD)
  @ApiOperation({ summary: 'Register that the upload completed (MISSING → UPLOADED)' })
  complete(@Param('id') id: string) {
    return this.documents.completeUpload(id);
  }

  @Get()
  @RequirePermissions(Permission.DOCUMENT_READ)
  @ApiOperation({ summary: 'List documents for an owner (metadata only; no storage URLs)' })
  list(@Query('ownerType') ownerType: string, @Query('ownerId') ownerId: string) {
    return this.documents.listForOwner(ownerType, ownerId);
  }

  @Post(':id/validate')
  @RequirePermissions(Permission.DOCUMENT_VALIDATE)
  @ApiOperation({ summary: 'Mark a document valid' })
  validate(@Param('id') id: string) {
    return this.documents.transitionStatus(id, DocumentStatus.VALID);
  }

  @Post(':id/reject')
  @RequirePermissions(Permission.DOCUMENT_VALIDATE)
  @ApiOperation({ summary: 'Reject a document' })
  reject(@Param('id') id: string) {
    return this.documents.transitionStatus(id, DocumentStatus.REJECTED);
  }

  @Post(':id/expire')
  @RequirePermissions(Permission.DOCUMENT_VALIDATE)
  @ApiOperation({ summary: 'Mark a document expired' })
  expire(@Param('id') id: string, @Body() dto: ExpireDto) {
    return this.documents.transitionStatus(id, DocumentStatus.EXPIRED, dto.expiresAt);
  }

  @Get(':id/access')
  @RequirePermissions(Permission.DOCUMENT_READ)
  @ApiOperation({ summary: 'Authorize access; returns a signed download URL (audited)' })
  access(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const canReadSensitive = user.permissions.includes(Permission.DOCUMENT_READ_SENSITIVE);
    return this.documents.authorizeAccess(id, canReadSensitive, user);
  }
}
