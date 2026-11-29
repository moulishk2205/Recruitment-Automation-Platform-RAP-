import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from '@rap/config';
import { AppException, ErrorCode, generateId, Role } from '@rap/shared';
import { HttpStatus } from '@nestjs/common';
import { AccessTokenPayload, RefreshTokenPayload } from './interfaces';

export interface AccessTokenSubject {
  id: string;
  email: string;
  roles: Role[];
  organizationId?: string | null;
}

/**
 * Issues and verifies JWTs. Access and refresh tokens use DISTINCT secrets so a
 * leaked access token can never be replayed as a refresh token. Refresh tokens
 * carry a `jti` and `family` to support rotation + reuse detection (RAP §12).
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfigService,
  ) {}

  async signAccessToken(
    subject: AccessTokenSubject,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const { jwt } = this.config;
    const payload: Omit<AccessTokenPayload, 'iat' | 'exp' | 'iss' | 'aud'> = {
      sub: subject.id,
      email: subject.email,
      roles: subject.roles,
      type: 'access',
      organizationId: subject.organizationId ?? null,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: jwt.accessSecret,
      expiresIn: jwt.accessTtl,
      issuer: jwt.issuer,
      audience: jwt.audience,
    });
    return { accessToken, expiresIn: jwt.accessTtl };
  }

  async signRefreshToken(
    userId: string,
    options: { jti?: string; family?: string } = {},
  ): Promise<{ refreshToken: string; jti: string; family: string; expiresIn: number }> {
    const { jwt } = this.config;
    const jti = options.jti ?? generateId();
    const family = options.family ?? generateId();
    const payload: Omit<RefreshTokenPayload, 'iat' | 'exp' | 'iss' | 'aud'> = {
      sub: userId,
      jti,
      family,
      type: 'refresh',
    };
    const refreshToken = await this.jwt.signAsync(payload, {
      secret: jwt.refreshSecret,
      expiresIn: jwt.refreshTtl,
      issuer: jwt.issuer,
      audience: jwt.audience,
    });
    return { refreshToken, jti, family, expiresIn: jwt.refreshTtl };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const payload = await this.verify<AccessTokenPayload>(token, this.config.jwt.accessSecret);
    if (payload.type !== 'access') {
      throw new AppException(ErrorCode.UNAUTHORIZED, 'Invalid token type.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    return payload;
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
    const payload = await this.verify<RefreshTokenPayload>(token, this.config.jwt.refreshSecret);
    if (payload.type !== 'refresh') {
      throw new AppException(ErrorCode.REFRESH_TOKEN_INVALID, 'Invalid refresh token.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    return payload;
  }

  /**
   * Sign a short-lived, single-purpose token (e.g. password reset). The
   * `purpose` claim scopes it so a reset token can't be used as anything else.
   */
  async signActionToken(sub: string, purpose: string, ttlSeconds: number): Promise<string> {
    return this.jwt.signAsync(
      { sub, purpose },
      { secret: this.config.jwt.accessSecret, expiresIn: ttlSeconds },
    );
  }

  async verifyActionToken(token: string, purpose: string): Promise<{ sub: string }> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; purpose: string }>(token, {
        secret: this.config.jwt.accessSecret,
      });
      if (payload.purpose !== purpose) {
        throw new Error('purpose mismatch');
      }
      return { sub: payload.sub };
    } catch {
      throw new AppException(ErrorCode.VALIDATION_FAILED, 'This link is invalid or has expired.', {
        status: HttpStatus.BAD_REQUEST,
      });
    }
  }

  private async verify<T extends object>(token: string, secret: string): Promise<T> {
    try {
      return await this.jwt.verifyAsync<T>(token, {
        secret,
        issuer: this.config.jwt.issuer,
        audience: this.config.jwt.audience,
      });
    } catch {
      throw new AppException(ErrorCode.UNAUTHORIZED, 'Token is invalid or expired.', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
  }
}
