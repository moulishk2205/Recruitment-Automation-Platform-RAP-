import { plainToInstance } from 'class-transformer';
import {
  IsBooleanString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  development = 'development',
  test = 'test',
  production = 'production',
}

/**
 * Declarative schema for process environment. Validated once at boot; the app
 * refuses to start on an invalid configuration (RAP §3: config validation).
 * Sensible dev defaults are applied so the API boots with no .env, while
 * production enforces real secrets (see refineForProduction).
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  @IsOptional()
  NODE_ENV: NodeEnv = NodeEnv.development;

  @IsInt()
  @Min(0)
  @Max(65535)
  @IsOptional()
  PORT = 4000;

  @IsString()
  @IsOptional()
  API_PREFIX = 'api/v1';

  /**
   * Absolute URL at which this API is reachable from the AI service.
   *
   * Used to build the callback URL handed to the AI service on dispatch. The
   * AI service may run in a different network namespace and cannot infer it.
   * When empty, dispatch still works but the AI service must be polled for
   * results instead of pushing them.
   */
  @IsString()
  @IsOptional()
  BACKEND_PUBLIC_URL = '';

  @IsString()
  @IsOptional()
  CORS_ORIGINS = 'http://localhost:3000';

  @IsString()
  @IsOptional()
  LOG_LEVEL = 'debug';

  @IsString()
  @IsOptional()
  LOG_FORMAT = 'pretty';

  // --- Auth / JWT ---
  @IsString()
  @MinLength(16)
  @IsOptional()
  JWT_ACCESS_SECRET = 'dev-access-secret-change-me-please-1234';

  @IsString()
  @MinLength(16)
  @IsOptional()
  JWT_REFRESH_SECRET = 'dev-refresh-secret-change-me-please-1234';

  @IsInt()
  @Min(60)
  @IsOptional()
  JWT_ACCESS_TTL = 900;

  @IsInt()
  @Min(300)
  @IsOptional()
  JWT_REFRESH_TTL = 1209600;

  @IsString()
  @IsOptional()
  JWT_ISSUER = 'rap-backend';

  @IsString()
  @IsOptional()
  JWT_AUDIENCE = 'rap-clients';

  @IsString()
  @IsOptional()
  REFRESH_COOKIE_NAME = 'rap_rt';

  @IsString()
  @IsOptional()
  REFRESH_COOKIE_DOMAIN = '';

  @IsBooleanString()
  @IsOptional()
  REFRESH_COOKIE_SECURE = 'false';

  @IsString()
  @IsOptional()
  REFRESH_COOKIE_SAMESITE = 'lax';

  @IsInt()
  @Min(4)
  @Max(15)
  @IsOptional()
  BCRYPT_SALT_ROUNDS = 12;

  // --- Rate limiting ---
  @IsInt()
  @Min(1)
  @IsOptional()
  RATE_LIMIT_TTL = 60;

  @IsInt()
  @Min(1)
  @IsOptional()
  RATE_LIMIT_MAX = 120;

  // --- Redis ---
  @IsBooleanString()
  @IsOptional()
  USE_REDIS = 'false';

  @IsString()
  @IsOptional()
  REDIS_URL = 'redis://localhost:6379';

  // --- Persistence ---
  @IsString()
  @IsOptional()
  PERSISTENCE_DRIVER = 'memory';

  @IsString()
  @IsOptional()
  DATABASE_URL = '';

  // --- Integrations (all optional; empty => adapter runs unconfigured) ---
  @IsString() @IsOptional() AI_SERVICE_BASE_URL = '';
  @IsString() @IsOptional() AI_SERVICE_API_KEY = '';
  @IsInt() @IsOptional() AI_SERVICE_TIMEOUT_MS = 15000;
  @IsInt() @IsOptional() AI_SERVICE_MAX_RETRIES = 2;

  @IsString() @IsOptional() TEMPORAL_ADDRESS = '';
  @IsString() @IsOptional() TEMPORAL_NAMESPACE = 'default';
  @IsString() @IsOptional() TEMPORAL_TASK_QUEUE = 'rap-workflows';

  @IsString() @IsOptional() STORAGE_PROVIDER = 'local';
  @IsString() @IsOptional() STORAGE_LOCAL_DIR = './storage';
  @IsString() @IsOptional() S3_BUCKET = '';
  @IsString() @IsOptional() S3_REGION = '';
  @IsString() @IsOptional() S3_ENDPOINT = '';
  @IsString() @IsOptional() S3_ACCESS_KEY_ID = '';
  @IsString() @IsOptional() S3_SECRET_ACCESS_KEY = '';
  @IsInt() @IsOptional() SIGNED_URL_TTL = 300;

  @IsString() @IsOptional() EMAIL_PROVIDER = 'console';
  @IsString() @IsOptional() SMS_PROVIDER = 'console';
  @IsString() @IsOptional() CALENDAR_PROVIDER = 'none';
  @IsString() @IsOptional() DOCUSIGN_BASE_URL = '';
  @IsString() @IsOptional() PROXYCURL_API_KEY = '';
  @IsString() @IsOptional() DICE_API_KEY = '';
  @IsString() @IsOptional() MONSTER_API_KEY = '';

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  INTERNAL_API_TOKEN = 'dev-internal-service-token-change-me';
}

/**
 * Validate + coerce the raw environment. Numeric/boolean env strings are cast
 * before validation so IsInt() etc. see real numbers.
 */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const numericKeys = [
    'PORT',
    'JWT_ACCESS_TTL',
    'JWT_REFRESH_TTL',
    'BCRYPT_SALT_ROUNDS',
    'RATE_LIMIT_TTL',
    'RATE_LIMIT_MAX',
    'AI_SERVICE_TIMEOUT_MS',
    'AI_SERVICE_MAX_RETRIES',
    'SIGNED_URL_TTL',
  ];
  const coerced: Record<string, unknown> = { ...config };
  for (const key of numericKeys) {
    if (typeof coerced[key] === 'string' && coerced[key] !== '') {
      coerced[key] = Number(coerced[key]);
    }
  }

  const validated = plainToInstance(EnvironmentVariables, coerced, {
    enableImplicitConversion: false,
    exposeDefaultValues: true,
  });

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    forbidUnknownValues: false,
  });

  if (errors.length > 0) {
    const messages = errors
      .map((e) => Object.values(e.constraints ?? {}).join(', '))
      .filter(Boolean)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${messages}`);
  }

  refineForProduction(validated);
  return validated;
}

/** Extra guards that only apply in production. */
function refineForProduction(env: EnvironmentVariables): void {
  if (env.NODE_ENV !== NodeEnv.production) return;

  const weak = [
    ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET],
    ['INTERNAL_API_TOKEN', env.INTERNAL_API_TOKEN],
  ] as const;

  for (const [name, value] of weak) {
    if (!value || value.includes('change-me') || value.startsWith('dev-')) {
      throw new Error(`${name} must be set to a strong secret in production.`);
    }
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ.');
  }
}
