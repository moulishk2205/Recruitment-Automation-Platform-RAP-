export type CookieSameSite = 'lax' | 'strict' | 'none';

export interface AppSection {
  nodeEnv: string;
  isProduction: boolean;
  isTest: boolean;
  port: number;
  apiPrefix: string;
  /**
   * Absolute base URL at which this API is reachable from the AI service.
   * Used to build the job callback target. Empty means the AI service must be
   * polled for results instead of pushing them.
   */
  publicUrl: string;
  corsOrigins: string[];
  logLevel: string;
  logFormat: 'pretty' | 'json';
}

export interface JwtSection {
  accessSecret: string;
  refreshSecret: string;
  accessTtl: number;
  refreshTtl: number;
  issuer: string;
  audience: string;
}

export interface CookieSection {
  name: string;
  domain: string;
  secure: boolean;
  sameSite: CookieSameSite;
}

export interface SecuritySection {
  bcryptSaltRounds: number;
  internalApiToken: string;
}

export interface RateLimitSection {
  ttl: number;
  limit: number;
}

export interface RedisSection {
  enabled: boolean;
  url: string;
}

export interface PersistenceSection {
  driver: 'memory' | 'prisma';
  databaseUrl: string;
}

export interface AiSection {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  configured: boolean;
}

export interface TemporalSection {
  address: string;
  namespace: string;
  taskQueue: string;
  configured: boolean;
}

export interface StorageSection {
  provider: 'local' | 's3';
  localDir: string;
  s3: {
    bucket: string;
    region: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
  signedUrlTtl: number;
}

export interface ProvidersSection {
  email: string;
  sms: string;
  calendar: string;
  docusignBaseUrl: string;
  proxycurlApiKey: string;
  diceApiKey: string;
  monsterApiKey: string;
}

export interface AppConfig {
  app: AppSection;
  jwt: JwtSection;
  cookie: CookieSection;
  security: SecuritySection;
  rateLimit: RateLimitSection;
  redis: RedisSection;
  persistence: PersistenceSection;
  ai: AiSection;
  temporal: TemporalSection;
  storage: StorageSection;
  providers: ProvidersSection;
}
