import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import {
  EmailTemplateDto,
  MailSettingsDto,
  OutreachHistoryQueryDto,
  OutreachRequestDto,
  OutreachSendDto,
} from './outreach.dto';
import { OutreachService } from './outreach.service';

/**
 * Candidate email outreach: the signed-in user's sender settings, their
 * templates, and sending personalised emails to selected candidates.
 */
@ApiTags('outreach')
@ApiBearerAuth('access-token')
@Controller()
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  // ---- Sender email (the user's own profile) ----

  @Get('me/mail-settings')
  @ApiOperation({ summary: 'Your sender email settings (the password is never returned)' })
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.outreach.getSettings(user.id);
  }

  @Put('me/mail-settings')
  @ApiOperation({ summary: 'Save your sender email settings' })
  saveSettings(@CurrentUser() user: AuthenticatedUser, @Body() dto: MailSettingsDto) {
    return this.outreach.saveSettings(user.id, dto);
  }

  @Post('me/mail-settings/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a test email to your own sending address' })
  testSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.outreach.testSettings(user.id);
  }

  // ---- Templates ----

  @Get('email-templates')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  listTemplates(@CurrentUser() user: AuthenticatedUser) {
    return this.outreach.listTemplates(user.id);
  }

  @Get('email-templates/variables')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: 'Placeholders a template may use' })
  variables() {
    return this.outreach.variables();
  }

  @Post('email-templates')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  createTemplate(@CurrentUser() user: AuthenticatedUser, @Body() dto: EmailTemplateDto) {
    return this.outreach.createTemplate(user.id, dto);
  }

  @Put('email-templates/:id')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  updateTemplate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: EmailTemplateDto) {
    return this.outreach.updateTemplate(user.id, id, dto);
  }

  @Delete('email-templates/:id')
  @HttpCode(204)
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  async deleteTemplate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.outreach.deleteTemplate(user.id, id);
  }

  // ---- Outreach ----

  @Post('outreach/preview')
  @HttpCode(200)
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: 'Render the email for each selected candidate and say who will be skipped' })
  preview(@CurrentUser() user: AuthenticatedUser, @Body() dto: OutreachRequestDto) {
    return this.outreach.preview(user.id, dto);
  }

  @Post('outreach/send')
  @HttpCode(200)
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: 'Send the personalised email to each selected candidate' })
  send(@CurrentUser() user: AuthenticatedUser, @Body() dto: OutreachSendDto) {
    return this.outreach.send(user.id, dto);
  }

  @Get('outreach')
  @RequirePermissions(Permission.CANDIDATE_CONTACT)
  @ApiOperation({ summary: 'Emails sent to a candidate or for a requirement, newest first' })
  history(@Query() query: OutreachHistoryQueryDto) {
    return this.outreach.history(query);
  }
}
