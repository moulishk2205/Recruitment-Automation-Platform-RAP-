import { Module } from '@nestjs/common';
import { AdminModule } from '@rap/admin';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginAttemptService } from './login-attempt.service';
import { MfaChallengeService } from './mfa-challenge.service';

/**
 * Auth feature (the /auth HTTP surface). Lives in apps/api because session
 * management is an API/BFF concern; it depends on the Users domain (services/admin)
 * for credentials and on the auth primitives (packages/auth, global) for tokens.
 */
@Module({
  imports: [AdminModule],
  controllers: [AuthController],
  providers: [AuthService, LoginAttemptService, MfaChallengeService],
})
export class AuthFeatureModule {}
