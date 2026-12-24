import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  passwordLoginSchema,
  registerCustomerSchema,
  registerPartnerSchema,
  resetPasswordSchema,
  sendOtpSchema,
  verify2faSchema,
  verifyOtpSchema,
} from '@anexticket/shared';
import { AllowPendingPasswordChange, AuthenticatedOnly, CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { loadEnv } from '../../config/env.config';
import {
  ChallengeTokenDto,
  ForgotPasswordDto,
  PasswordLoginDto,
  RegisterCustomerDto,
  RegisterPartnerDto,
  ResetPasswordDto,
  SendOtpDto,
  Verify2faDto,
  VerifyOtpDto,
} from './auth.dto';
import { AuthService } from './auth.service';

const REFRESH_COOKIE = 'at_refresh';
const CSRF_COOKIE = 'at_csrf';

const challengeSchema = z.object({ challengeToken: z.string().min(16) });

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('otp/send')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ operationId: 'sendOtp', summary: 'Send 6-digit login OTP (Customer / Engineer)' })
  @ApiBody({ type: SendOtpDto })
  async sendOtp(
    @Body(new ZodValidationPipe(sendOtpSchema)) body: SendOtpDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authService.sendOtp(body.phone, meta);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ operationId: 'verifyOtp', summary: 'Verify OTP and establish authenticated session' })
  @ApiBody({ type: VerifyOtpDto })
  async verifyOtp(
    @Body(new ZodValidationPipe(verifyOtpSchema))
    body: z.infer<typeof verifyOtpSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyOtpAndLogin(body, meta);
    this.setAuthCookies(res, result.refreshToken, result.refreshMaxAgeMs, result.csrfToken);
    return result.loginData;
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ operationId: 'passwordLogin', summary: 'Password login (Partner users & Admin portal)' })
  @ApiBody({ type: PasswordLoginDto })
  async login(
    @Body(new ZodValidationPipe(passwordLoginSchema))
    body: z.infer<typeof passwordLoginSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.passwordLogin(body, meta);
    if (result.challenge) {
      return result.challenge;
    }
    this.setAuthCookies(
      res,
      result.issued!.refreshToken,
      result.issued!.refreshMaxAgeMs,
      result.issued!.csrfToken,
    );
    return result.issued!.loginData;
  }

  @Public()
  @Post('register/customer')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ operationId: 'registerCustomer', summary: 'Self-register a new Customer account after OTP verification' })
  @ApiBody({ type: RegisterCustomerDto })
  async registerCustomer(
    @Body(new ZodValidationPipe(registerCustomerSchema))
    body: z.infer<typeof registerCustomerSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registerCustomer(body, meta);
    this.setAuthCookies(res, result.refreshToken, result.refreshMaxAgeMs, result.csrfToken);
    return result.loginData;
  }

  @Public()
  @Post('register/partner')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    operationId: 'registerPartner',
    summary: 'Submit a Partner registration (requires Admin approval before sign-in)',
  })
  @ApiBody({ type: RegisterPartnerDto })
  async registerPartner(
    @Body(new ZodValidationPipe(registerPartnerSchema))
    body: z.infer<typeof registerPartnerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authService.registerPartner(body, meta);
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ operationId: 'forgotPassword', summary: 'Request a 6-digit password reset code (anti-enumeration)' })
  @ApiBody({ type: ForgotPasswordDto })
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema))
    body: z.infer<typeof forgotPasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authService.forgotPassword(body, meta);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ operationId: 'resetPassword', summary: 'Verify reset code, update password, and revoke active sessions' })
  @ApiBody({ type: ResetPasswordDto })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: z.infer<typeof resetPasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authService.resetPassword(body, meta);
  }

  @Public()
  @Post('2fa/setup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'setup2fa', summary: 'Initialize TOTP 2FA secret using setup challenge token' })
  @ApiBody({ type: ChallengeTokenDto })
  async setup2fa(
    @Body(new ZodValidationPipe(challengeSchema)) body: { challengeToken: string },
  ) {
    return this.authService.initTotpSetup(body.challengeToken);
  }

  @Public()
  @Post('2fa/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ operationId: 'verify2fa', summary: 'Verify TOTP 2FA code and issue access + refresh tokens' })
  @ApiBody({ type: Verify2faDto })
  async verify2fa(
    @Body(new ZodValidationPipe(verify2faSchema))
    body: z.infer<typeof verify2faSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verify2faAndLogin(body.challengeToken, body.code, meta);
    this.setAuthCookies(res, result.refreshToken, result.refreshMaxAgeMs, result.csrfToken);
    return result.loginData;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'refreshSession', summary: 'Rotate opaque refresh token cookie and issue new access token' })
  async refresh(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertAllowedOrigin(req);
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const result = await this.authService.refreshSession(cookies?.[REFRESH_COOKIE], meta);
    this.setAuthCookies(res, result.refreshToken, result.refreshMaxAgeMs, result.csrfToken);
    return result.loginData;
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'logout', summary: 'Revoke current refresh token family and clear auth cookies' })
  async logout(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertAllowedOrigin(req);
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    await this.authService.logout(cookies?.[REFRESH_COOKIE], undefined, meta);
    this.clearAuthCookies(res);
    return { loggedOut: true };
  }

  @Get('me')
  @ApiBearerAuth()
  @AuthenticatedOnly()
  @AllowPendingPasswordChange()
  @ApiOperation({ operationId: 'getMe', summary: 'Get authenticated user profile, roles, and permissions' })
  async me(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.getMe(user.userId);
  }

  private assertAllowedOrigin(req: Request): void {
    const origin = req.header('origin');
    if (!origin) return;
    if (!loadEnv().allowedOrigins.includes(origin)) {
      throw new AppException(
        'CSRF_ORIGIN_REJECTED',
        'Cross-origin cookie request rejected',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private setAuthCookies(
    res: Response,
    refreshToken: string,
    maxAgeMs: number,
    csrfToken: string,
  ): void {
    const env = loadEnv();
    const isProd = env.NODE_ENV === 'production';
    res.cookie(REFRESH_COOKIE, refreshToken, {
      httpOnly: true,
      secure: isProd || env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: maxAgeMs,
    });
    res.cookie(CSRF_COOKIE, csrfToken, {
      httpOnly: false,
      secure: isProd || env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/',
      maxAge: maxAgeMs,
    });
  }

  private clearAuthCookies(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
  }
}
