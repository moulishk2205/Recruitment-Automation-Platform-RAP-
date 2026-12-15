import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppConfigService } from '@rap/config';
import { RapLogger } from '@rap/logger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { buildValidationPipe } from './common/pipes/validation-pipe.factory';

const PAGINATION_HEADERS = 'X-Total-Count, X-Page, X-Page-Size, X-Total-Pages, X-Request-Id';

export async function createApp(): Promise<any> {
  // Buffer logs until the DI-provided RapLogger is available.
  const app = await NestFactory.create(AppModule, { bufferLogs: true, cors: false });

  const logger = app.get(RapLogger);
  app.useLogger(logger);

  const config = app.get(AppConfigService);
  const { app: appCfg, cookie } = { app: config.app, cookie: config.cookie };

  // Security headers + cookie parsing (refresh token travels as an httpOnly cookie).
  app.use(helmet());
  app.use(cookieParser());

  // CORS — credentials true so the browser sends the refresh cookie.
  app.enableCors({
    origin: appCfg.corsOrigins.length > 0 ? appCfg.corsOrigins : true,
    credentials: true,
    exposedHeaders: PAGINATION_HEADERS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Versioned global prefix; health probes stay at the root.
  app.setGlobalPrefix(appCfg.apiPrefix, { exclude: ['health', 'health/ready'] });

  app.useGlobalPipes(buildValidationPipe());
  app.enableShutdownHooks();

  // OpenAPI / Swagger
  const swaggerConfig = new DocumentBuilder()
    .setTitle('RAP — Recruitment Automation Platform API')
    .setDescription(
      'NestJS API/BFF for the RAP US IT staffing operating system. ' +
        'Responses are raw DTOs; list endpoints return bare arrays with pagination in ' +
        'X-Total-* headers. Errors use { statusCode, code, message, error, traceId, errors[] }.',
    )
    .setVersion('0.1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'access-token',
    )
    .addCookieAuth(cookie.name, { type: 'apiKey', in: 'cookie' }, 'refresh-token')
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(`${appCfg.apiPrefix}/docs`, app, document, {
    swaggerOptions: { persistAuthorization: true },
  });

  await app.init();
  return app;
}

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get(AppConfigService);
  const appCfg = config.app;
  const logger = app.get(RapLogger);
  await app.listen(appCfg.port);
  logger.log(
    `RAP API listening on http://localhost:${appCfg.port}/${appCfg.apiPrefix} ` +
      `(docs: /${appCfg.apiPrefix}/docs)`,
    'Bootstrap',
  );
}

if (require.main === module) void bootstrap();
