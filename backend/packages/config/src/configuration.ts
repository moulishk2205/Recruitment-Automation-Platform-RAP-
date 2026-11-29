import { AppConfig, CookieSameSite } from './config.types';
import { EnvironmentVariables, NodeEnv, validateEnv } from './environment.validation';

function toBool(value: string | boolean): boolean {
  return value === true || value === 'true' || value === '1';
}

function csv(value: string): string[] {
  return value
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

/** Build the strongly-typed, nested config object from validated env. */
export function buildConfig(env: EnvironmentVariables): AppConfig {
  const sameSite = (['lax', 'strict', 'none'] as const).includes(
    env.REFRESH_COOKIE_SAMESITE as CookieSameSite,
  )
    ? (env.REFRESH_COOKIE_SAMESITE as CookieSameSite)
    : 'lax';

  return {
    app: {
      nodeEnv: env.NODE_ENV,
      isProduction: env.NODE_ENV === NodeEnv.production,
      isTest: env.NODE_ENV === NodeEnv.test,
      port: env.PORT,
      apiPrefix: env.API_PREFIX,
      /** Absolute base URL used to build the AI service's callback target. */
      publicUrl: env.BACKEND_PUBLIC_URL,
      corsOrigins: csv(env.CORS_ORIGINS),
      logLevel: env.LOG_LEVEL,
      logFormat: env.LOG_FORMAT === 'json' ? 'json' : 'pretty',
    },
    jwt: {
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessTtl: env.JWT_ACCESS_TTL,
      refreshTtl: env.JWT_REFRESH_TTL,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    },
    cookie: {
      name: env.REFRESH_COOKIE_NAME,
      domain: env.REFRESH_COOKIE_DOMAIN,
      secure: toBool(env.REFRESH_COOKIE_SECURE),
      sameSite,
    },
    security: {
      bcryptSaltRounds: env.BCRYPT_SALT_ROUNDS,
      internalApiToken: env.INTERNAL_API_TOKEN,
    },
    rateLimit: {
      ttl: env.RATE_LIMIT_TTL,
      limit: env.RATE_LIMIT_MAX,
    },
    redis: {
      enabled: toBool(env.USE_REDIS),
      url: env.REDIS_URL,
    },
    persistence: {
      // Mirrors `usingPrisma()` in @rap/persistence, including the test rule:
      // the suite runs on in-memory adapters with no database available.
      driver:
        env.NODE_ENV !== NodeEnv.test && env.PERSISTENCE_DRIVER === 'prisma' ? 'prisma' : 'memory',
      databaseUrl: env.DATABASE_URL,
    },
    ai: {
      baseUrl: env.AI_SERVICE_BASE_URL,
      apiKey: env.AI_SERVICE_API_KEY,
      timeoutMs: env.AI_SERVICE_TIMEOUT_MS,
      maxRetries: env.AI_SERVICE_MAX_RETRIES,
      configured: env.AI_SERVICE_BASE_URL.trim().length > 0,
    },
    temporal: {
      address: env.TEMPORAL_ADDRESS,
      namespace: env.TEMPORAL_NAMESPACE,
      taskQueue: env.TEMPORAL_TASK_QUEUE,
      configured: env.TEMPORAL_ADDRESS.trim().length > 0,
    },
    storage: {
      provider: env.STORAGE_PROVIDER === 's3' ? 's3' : 'local',
      localDir: env.STORAGE_LOCAL_DIR,
      s3: {
        bucket: env.S3_BUCKET,
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
      signedUrlTtl: env.SIGNED_URL_TTL,
    },
    providers: {
      email: env.EMAIL_PROVIDER,
      sms: env.SMS_PROVIDER,
      calendar: env.CALENDAR_PROVIDER,
      docusignBaseUrl: env.DOCUSIGN_BASE_URL,
      proxycurlApiKey: env.PROXYCURL_API_KEY,
      diceApiKey: env.DICE_API_KEY,
      monsterApiKey: env.MONSTER_API_KEY,
    },
  };
}

/**
 * @nestjs/config `load` factory. Validates process.env once and returns the
 * nested config. Registered by ConfigPackageModule.
 */
export function configuration(): AppConfig {
  return buildConfig(validateEnv(process.env as Record<string, unknown>));
}
