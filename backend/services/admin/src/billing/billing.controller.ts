import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { PaginationQueryDto, Permission } from '@rap/shared';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BillingService } from './billing.service';
import { BillingPlan, InvoiceStatus } from './billing.entity';

class ListInvoicesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() organizationId?: string;
  @ApiPropertyOptional({ enum: InvoiceStatus }) @IsOptional() @IsEnum(InvoiceStatus) status?: InvoiceStatus;
}

class LineItemDto {
  @ApiProperty() @IsString() description!: string;
  @ApiProperty() @IsInt() @Min(1) quantity!: number;
  @ApiProperty() @IsNumber() @Min(0) unitAmount!: number;
}

class CreateInvoiceDto {
  @ApiProperty() @IsString() organizationId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) dueInDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() subscriptionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() placementId?: string;
  @ApiProperty({ type: [LineItemDto] })
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => LineItemDto)
  lineItems!: LineItemDto[];
}

class UpsertSubscriptionDto {
  @ApiProperty() @IsString() organizationId!: string;
  @ApiProperty({ enum: BillingPlan }) @IsEnum(BillingPlan) plan!: BillingPlan;
  @ApiProperty() @IsInt() @Min(1) seats!: number;
  @ApiProperty() @IsNumber() @Min(0) pricePerSeat!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() currency?: string;
  @ApiProperty() @IsISO8601() renewsAt!: string;
}

/** Super-admin billing management (BRD Super Admin portal). */
@ApiTags('admin')
@ApiBearerAuth('access-token')
@Controller('admin/billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('invoices')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'List all invoices (bare array + X-Total-* headers)' })
  listInvoices(@Query() query: ListInvoicesQueryDto) {
    return this.billing.listInvoices({
      page: query.page,
      pageSize: query.pageSize,
      organizationId: query.organizationId,
      status: query.status,
    });
  }

  @Post('invoices')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'Create an invoice' })
  createInvoice(@Body() dto: CreateInvoiceDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.billing.createInvoice(dto, actor);
  }

  @Post('invoices/:id/send')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'Mark an invoice as sent' })
  send(@Param('id') id: string) {
    return this.billing.transitionInvoice(id, InvoiceStatus.SENT);
  }

  @Post('invoices/:id/pay')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'Mark an invoice as paid' })
  pay(@Param('id') id: string) {
    return this.billing.transitionInvoice(id, InvoiceStatus.PAID);
  }

  @Post('invoices/:id/void')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'Void an invoice' })
  void(@Param('id') id: string) {
    return this.billing.transitionInvoice(id, InvoiceStatus.VOID);
  }

  @Get('subscriptions')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'List subscriptions' })
  listSubscriptions(@Query('organizationId') organizationId?: string) {
    return this.billing.listSubscriptions(organizationId);
  }

  @Post('subscriptions')
  @RequirePermissions(Permission.BILLING_MANAGE)
  @ApiOperation({ summary: 'Create or update an organization subscription' })
  upsertSubscription(@Body() dto: UpsertSubscriptionDto) {
    return this.billing.upsertSubscription(dto);
  }
}
