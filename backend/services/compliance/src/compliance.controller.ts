import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { Permission } from '@rap/shared';
import { ComplianceService } from './compliance.service';
import { EvaluateComplianceDto } from './dto/evaluate-compliance.dto';
import { VendorService } from './vendors/vendor.service';

@ApiTags('compliance')
@ApiBearerAuth('access-token')
@Controller('compliance')
export class ComplianceController {
  constructor(
    private readonly compliance: ComplianceService,
    private readonly vendors: VendorService,
  ) {}

  @Post('evaluate')
  @RequirePermissions(Permission.COMPLIANCE_READ)
  @ApiOperation({ summary: 'Evaluate compliance for a candidate↔requirement (RAP business rules)' })
  evaluate(@Body() dto: EvaluateComplianceDto) {
    return this.compliance.evaluate(dto.candidateId, dto.requirementId, {
      taxTerm: dto.taxTerm,
      primary: dto.primary ?? true,
      interviewConflict: dto.interviewConflict,
      internalSearchPerformed: dto.internalSearchPerformed,
    });
  }

  @Get('vendors')
  @RequirePermissions(Permission.COMPLIANCE_READ)
  @ApiOperation({ summary: 'List vendors with their compliance status (NCA / rate / H1B)' })
  vendorList() {
    return this.vendors.list();
  }
}
