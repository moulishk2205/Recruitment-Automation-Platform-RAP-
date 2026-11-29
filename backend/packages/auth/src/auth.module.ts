import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { PASSWORD_HASHER } from './constants';
import { BcryptPasswordHasher } from './password/bcrypt-password-hasher';
import { JwtStrategy } from './strategies/jwt.strategy';
import { TokenService } from './token.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { RolesGuard } from './guards/roles.guard';
import { REFRESH_TOKEN_STORE } from './refresh/refresh-token-store';
import { InMemoryRefreshTokenStore } from './refresh/in-memory-refresh-token-store';

/**
 * Cross-cutting auth primitives (RAP §5A).
 *
 * Registers passport + JWT infrastructure, the token service, the password
 * hasher (behind the PASSWORD_HASHER token), and the guards. Feature modules
 * import nothing extra to use @RequirePermissions()/@CurrentUser(); apps/api
 * wires the guards globally via APP_GUARD.
 */
@Global()
@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    // Secrets/expiry are supplied per-call by TokenService; JwtService is shared.
    JwtModule.register({}),
  ],
  providers: [
    JwtStrategy,
    TokenService,
    JwtAuthGuard,
    PermissionsGuard,
    RolesGuard,
    { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
    { provide: REFRESH_TOKEN_STORE, useClass: InMemoryRefreshTokenStore },
  ],
  exports: [
    JwtModule,
    PassportModule,
    TokenService,
    JwtAuthGuard,
    PermissionsGuard,
    RolesGuard,
    PASSWORD_HASHER,
    REFRESH_TOKEN_STORE,
  ],
})
export class AuthModule {}
