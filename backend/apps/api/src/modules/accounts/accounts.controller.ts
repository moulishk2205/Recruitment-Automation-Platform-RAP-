import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { AccountsService } from './accounts.service';
import {
  CreateAccountDto,
  CreateContactDto,
  ListAccountsQueryDto,
  UpdateAccountDto,
} from './accounts.dto';

@ApiTags('accounts')
@ApiBearerAuth('access-token')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @RequirePermissions(Permission.ACCOUNT_VIEW)
  @ApiOperation({ summary: 'List client accounts (bare array + X-Total-* headers)' })
  list(@Query() query: ListAccountsQueryDto) {
    return this.accounts.list(query);
  }

  @Post()
  @RequirePermissions(Permission.ACCOUNT_MANAGE)
  @ApiOperation({ summary: 'Create a client account' })
  create(@Body() dto: CreateAccountDto) {
    return this.accounts.create(dto);
  }

  @Get(':id')
  @RequirePermissions(Permission.ACCOUNT_VIEW)
  @ApiOperation({ summary: 'Get an account' })
  getById(@Param('id') id: string) {
    return this.accounts.getById(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.ACCOUNT_MANAGE)
  @ApiOperation({ summary: 'Update an account' })
  update(@Param('id') id: string, @Body() dto: UpdateAccountDto) {
    return this.accounts.update(id, dto);
  }

  @Get(':id/requirements')
  @RequirePermissions(Permission.REQUIREMENT_READ)
  @ApiOperation({ summary: "An account's requirements" })
  requirements(@Param('id') id: string) {
    return this.accounts.requirementsFor(id);
  }

  @Get(':id/submissions')
  @RequirePermissions(Permission.SUBMISSION_READ)
  @ApiOperation({ summary: "An account's submissions" })
  submissions(@Param('id') id: string) {
    return this.accounts.submissionsFor(id);
  }

  @Get(':id/metrics')
  @RequirePermissions(Permission.ANALYTICS_READ)
  @ApiOperation({ summary: 'Account performance metrics' })
  metrics(@Param('id') id: string) {
    return this.accounts.metrics(id);
  }

  @Get(':id/contacts')
  @RequirePermissions(Permission.ACCOUNT_VIEW)
  @ApiOperation({ summary: "An account's contacts" })
  contacts(@Param('id') id: string) {
    return this.accounts.listContacts(id);
  }

  @Post(':id/contacts')
  @RequirePermissions(Permission.ACCOUNT_MANAGE)
  @ApiOperation({ summary: 'Add a contact to an account' })
  addContact(@Param('id') id: string, @Body() dto: CreateContactDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.accounts.addContact(id, dto, actor);
  }
}
