import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigService, ConfigPackageModule } from '@rap/config';
import { LoggerModule } from '@rap/logger';
import { PersistenceModule } from '@rap/persistence';
import { AuthModule, JwtAuthGuard, PermissionsGuard, RolesGuard } from '@rap/auth';
import { AdminModule, OperationsModule, TeamsModule } from '@rap/admin';
import { CandidateModule } from '@rap/candidate';
import { EmployerModule } from '@rap/employer';
import { RecruiterModule } from '@rap/recruiter';
import { AnalyticsModule } from '@rap/analytics';
import { ComplianceModule } from '@rap/compliance';
import { DocumentModule } from '@rap/candidate';
import { SourcingModule, AiJobModule } from '@rap/sourcing';
import { SupportModule } from '@rap/support';
import { IntegrationsModule } from '@rap/integrations';
import { NotificationsModule } from '@rap/notifications';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PaginationHeaderInterceptor } from './common/interceptors/pagination-header.interceptor';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { EmptyQueryMiddleware } from './common/middleware/empty-query.middleware';
import { HealthModule } from './health/health.module';
import { AuthFeatureModule } from './modules/auth/auth.module';
import { CandidatePortalModule } from './modules/candidate-portal/candidate-portal.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { RequirementWorkspaceModule } from './modules/requirement-workspace/requirement-workspace.module';

/**
 * Composition root for the RAP API.
 *
 * Global order matters:
 *  - Guards run Throttler -> Jwt -> Permissions -> Roles.
 *  - The exception filter renders the frontend-compatible error body.
 *  - The pagination interceptor converts PaginatedResult -> bare array + headers.
 * Feature modules (services/*) are mounted here in later phases.
 */
@Module({
  imports: [
    ConfigPackageModule,
    LoggerModule,
    PersistenceModule,
    AuthModule,
    IntegrationsModule,
    NotificationsModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        throttlers: [
          {
            ttl: config.rateLimit.ttl * 1000,
            limit: config.rateLimit.limit,
          },
        ],
        // Rate limiting is not exercised by the automated tests (they log in many
        // times in <1min); keep it active in dev/prod, skip under NODE_ENV=test.
        skipIf: () => config.app.isTest,
      }),
    }),
    HealthModule,
    // Identity & RBAC (Phase 2)
    AdminModule,
    AuthFeatureModule,
    // Operations portal — SLA / escalation / workload (gap analysis §5.3)
    OperationsModule,
    // Recruiting-Manager portal — teams / metrics / approvals (gap analysis §5.4)
    TeamsModule,
    // Core recruitment entities (Phase 3)
    CandidateModule,
    EmployerModule,
    RecruiterModule,
    AnalyticsModule,
    // Compliance (Phase 4)
    ComplianceModule,
    // Documents, sourcing, support & external boundaries (Phase 5–6)
    DocumentModule,
    SourcingModule,
    SupportModule,
    // Candidate self-service portal (Phase 8)
    CandidatePortalModule,
    // Account-Manager portal — accounts/contacts/metrics (gap analysis §5.5)
    AccountsModule,
    // AI orchestration — jobs / prompts / usage (gap analysis §5.9)
    AiJobModule,
    // Requirement-centric recruiter workspace (workflow v2): /requirements/:reqId/*
    RequirementWorkspaceModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: PaginationHeaderInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // EmptyQueryMiddleware runs first so empty-string filters are stripped before
    // the global ValidationPipe validates enum query params.
    consumer.apply(EmptyQueryMiddleware, CorrelationIdMiddleware).forRoutes('*');
  }
}
