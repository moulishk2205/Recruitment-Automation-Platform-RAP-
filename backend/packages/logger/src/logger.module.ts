import { Global, Module } from '@nestjs/common';
import { RapLogger } from './logger.service';

/**
 * Global logging module. Exposes `RapLogger` (also wired as the Nest app logger
 * in apps/api bootstrap). Depends on the globally-available AppConfigService.
 */
@Global()
@Module({
  providers: [RapLogger],
  exports: [RapLogger],
})
export class LoggerModule {}
