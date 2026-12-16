import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { AppConfigService } from '@rap/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto, ForgotPasswordDto, MfaVerifyDto, ResetPasswordDto } from './dto/password.dto';

// S2: strict per-route limits on credential endpoints (defence against
// credential stuffing / brute force), tighter than the global throttle.
const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
const REFRESH_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfigService,
  ) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate; returns { user, tokens, mfaRequired } + sets refresh cookie' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { response, refreshToken, refreshMaxAgeMs } = await this.auth.login(dto);
    if (refreshToken) this.setRefreshCookie(res, refreshToken, refreshMaxAgeMs);
    return response;
  }

  @Public()
  @Throttle(REFRESH_THROTTLE)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange the refresh cookie for a fresh access token (rotates cookie)' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.readRefreshCookie(req);
    const { response, refreshToken, refreshMaxAgeMs } = await this.auth.refresh(token);
    if (refreshToken) this.setRefreshCookie(res, refreshToken, refreshMaxAgeMs);
    return response;
  }

  @Post('logout')
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke the refresh token and clear the cookie' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.auth.logout(this.readRefreshCookie(req), user?.id);
    this.clearRefreshCookie(res);
  }

  @Post('change-password')
  @ApiBearerAuth('access-token')
  @Throttle(AUTH_THROTTLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Change your own password (needs the current one)' })
  async changePassword(@Body() dto: ChangePasswordDto, @CurrentUser() user: AuthenticatedUser) {
    await this.auth.changePassword(user.id, dto);
  }

  @Get('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Return the authenticated user (rehydrates the session)' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.id);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Request a password reset (always succeeds; no user enumeration)' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Complete a password reset using the emailed token' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify an MFA challenge; on success issues the session (S4)' })
  async mfaVerify(@Body() dto: MfaVerifyDto, @Res({ passthrough: true }) res: Response) {
    const { response, refreshToken, refreshMaxAgeMs } = await this.auth.mfaVerify(dto);
    if (refreshToken) this.setRefreshCookie(res, refreshToken, refreshMaxAgeMs);
    return response;
  }

  // ---- cookie helpers ----

  private setRefreshCookie(res: Response, token: string, maxAgeMs: number): void {
    res.cookie(this.config.cookie.name, token, this.auth.buildCookieOptions(maxAgeMs));
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(this.config.cookie.name, this.auth.buildCookieOptions(0));
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    return cookies?.[this.config.cookie.name];
  }
}
