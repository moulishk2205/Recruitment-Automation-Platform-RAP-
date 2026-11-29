import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { PaginationQueryDto, Permission } from '@rap/shared';
import { BillingService } from './billing.service';

/** Employer-facing billing (own organization only) — BRD Employer portal. */
@ApiTags('billing')
@ApiBearerAuth('access-token')
@Controller('billing/me')
export class BillingMeController {
  constructor(private readonly billing: BillingService) {}

  private orgOrThrow(user: AuthenticatedUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('No organization is associated with this account.');
    }
    return user.organizationId;
  }

  @Get('invoices')
  @RequirePermissions(Permission.BILLING_READ)
  @ApiOperation({ summary: "Current organization's invoices (bare array + headers)" })
  invoices(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.billing.listInvoices({
      page: query.page,
      pageSize: query.pageSize,
      organizationId: this.orgOrThrow(user),
    });
  }

  @Get('subscription')
  @RequirePermissions(Permission.BILLING_READ)
  @ApiOperation({ summary: "Current organization's subscription(s)" })
  subscription(@CurrentUser() user: AuthenticatedUser) {
    return this.billing.listSubscriptions(this.orgOrThrow(user));
  }
}
