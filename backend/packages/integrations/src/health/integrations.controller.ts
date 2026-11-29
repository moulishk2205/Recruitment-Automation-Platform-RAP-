import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@rap/auth';
import { AppConfigService } from '@rap/config';
import { Permission } from '@rap/shared';

/**
 * Integration health/status (RAP §8 /integrations). Reports whether each
 * external boundary is configured — NEVER exposes API keys or credentials.
 */
@ApiTags('integrations')
@ApiBearerAuth('access-token')
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly config: AppConfigService) {}

  @Get('status')
  @RequirePermissions(Permission.INTEGRATION_READ)
  @ApiOperation({ summary: 'Configured-status of external integrations (no secrets)' })
  status() {
    const c = this.config;
    return {
      ai: { configured: c.ai.configured },
      temporal: { configured: c.temporal.configured, namespace: c.temporal.namespace },
      storage: { provider: c.storage.provider },
      email: { provider: c.providers.email },
      sms: { provider: c.providers.sms },
      calendar: { provider: c.providers.calendar },
      esignature: { configured: c.providers.docusignBaseUrl.trim().length > 0 },
      jobPortals: {
        dice: c.providers.diceApiKey.trim().length > 0,
        monster: c.providers.monsterApiKey.trim().length > 0,
      },
      enrichment: { configured: c.providers.proxycurlApiKey.trim().length > 0 },
      redis: { enabled: c.redis.enabled },
      persistence: { driver: c.persistence.driver },
    };
  }
}
