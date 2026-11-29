import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiSection,
  AppConfig,
  AppSection,
  CookieSection,
  JwtSection,
  PersistenceSection,
  ProvidersSection,
  RateLimitSection,
  RedisSection,
  SecuritySection,
  StorageSection,
  TemporalSection,
} from './config.types';

/**
 * Typed accessor over the validated configuration. Domain code depends on this
 * rather than reading `process.env` or untyped ConfigService keys.
 */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  get app(): AppSection {
    return this.config.getOrThrow('app', { infer: true });
  }

  get jwt(): JwtSection {
    return this.config.getOrThrow('jwt', { infer: true });
  }

  get cookie(): CookieSection {
    return this.config.getOrThrow('cookie', { infer: true });
  }

  get security(): SecuritySection {
    return this.config.getOrThrow('security', { infer: true });
  }

  get rateLimit(): RateLimitSection {
    return this.config.getOrThrow('rateLimit', { infer: true });
  }

  get redis(): RedisSection {
    return this.config.getOrThrow('redis', { infer: true });
  }

  get persistence(): PersistenceSection {
    return this.config.getOrThrow('persistence', { infer: true });
  }

  get ai(): AiSection {
    return this.config.getOrThrow('ai', { infer: true });
  }

  get temporal(): TemporalSection {
    return this.config.getOrThrow('temporal', { infer: true });
  }

  get storage(): StorageSection {
    return this.config.getOrThrow('storage', { infer: true });
  }

  get providers(): ProvidersSection {
    return this.config.getOrThrow('providers', { infer: true });
  }

  get isProduction(): boolean {
    return this.app.isProduction;
  }
}
