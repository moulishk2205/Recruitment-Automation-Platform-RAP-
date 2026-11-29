import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OfferStatus, PaginationQueryDto, PlacementStatus, TaxTerm } from '@rap/shared';
import { IsEnum, IsISO8601, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Offer } from '../domain/offer.entity';
import { Placement } from '../domain/placement.entity';

export class ListOffersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OfferStatus }) @IsOptional() @IsEnum(OfferStatus) status?: OfferStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requirementId?: string;
}

export class ListPlacementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PlacementStatus }) @IsOptional() @IsEnum(PlacementStatus) status?: PlacementStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() candidateId?: string;
}

export class FollowUpDto {
  @ApiProperty() @IsString() note!: string;
}

export class CreateOfferDto {
  @ApiProperty() @IsString() candidateId!: string;
  @ApiProperty() @IsString() requirementId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() submissionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pipelineEntryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) billRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) payRate?: number;
  @ApiPropertyOptional({ default: 'USD' }) @IsOptional() @IsString() currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() startDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() location?: string;
  @ApiPropertyOptional({ enum: TaxTerm }) @IsOptional() @IsEnum(TaxTerm) taxTerm?: TaxTerm;
}

export class OfferDecisionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() note?: string;
}

export interface OfferView {
  id: string;
  reference: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  status: string;
  billRate: number | null;
  payRate: number | null;
  currency: string;
  startDate: string | null;
  location: string | null;
  taxTerm: TaxTerm | null;
  submissionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlacementView {
  id: string;
  offerId: string;
  candidateId: string;
  candidateName: string;
  requirementId: string;
  requirementTitle: string;
  clientName: string;
  status: string;
  startDate: string;
  endDate: string | null;
  billRate: number | null;
  currency: string;
  nextFollowUpAt: string | null;
  followUps: Placement['followUps'];
  createdAt: string;
  updatedAt: string;
}

export function toOfferView(o: Offer): OfferView {
  return {
    id: o.id, reference: o.reference, candidateId: o.candidateId, candidateName: o.candidateName,
    requirementId: o.requirementId, requirementTitle: o.requirementTitle, clientName: o.clientName,
    status: o.status, billRate: o.billRate, payRate: o.payRate, currency: o.currency,
    startDate: o.startDate, location: o.location, taxTerm: o.taxTerm, submissionId: o.submissionId,
    createdAt: o.createdAt, updatedAt: o.updatedAt,
  };
}

export function toPlacementView(p: Placement): PlacementView {
  return {
    id: p.id, offerId: p.offerId, candidateId: p.candidateId, candidateName: p.candidateName,
    requirementId: p.requirementId, requirementTitle: p.requirementTitle, clientName: p.clientName,
    status: p.status, startDate: p.startDate, endDate: p.endDate, billRate: p.billRate,
    currency: p.currency, nextFollowUpAt: p.nextFollowUpAt, followUps: p.followUps,
    createdAt: p.createdAt, updatedAt: p.updatedAt,
  };
}
