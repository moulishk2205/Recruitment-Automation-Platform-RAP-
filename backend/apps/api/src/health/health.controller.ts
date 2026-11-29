import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppConfigService } from '@rap/config';
import { Public } from '@rap/auth';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(private readonly config: AppConfigService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness probe', description: 'Always public; no auth required.' })
  @ApiOkResponse({ description: 'Service is up.' })
  live() {
    return {
      status: 'ok',
      service: 'rap-api',
      env: this.config.app.nodeEnv,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe' })
  @ApiOkResponse({ description: 'Dependencies status snapshot.' })
  ready() {
    return {
      status: 'ok',
      persistence: this.config.persistence.driver,
      redis: this.config.redis.enabled ? 'enabled' : 'disabled',
      integrations: {
        ai: this.config.ai.configured,
        temporal: this.config.temporal.configured,
      },
      timestamp: new Date().toISOString(),
    };
  }
}
