import { Global, Module } from '@nestjs/common';
import { AccessTokenVerifier } from '../../common/guards/access-token.verifier';
import { loadEnv } from '../../config/env.config';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CaslAbilityFactory } from './casl-ability.factory';
import { JwtTokenService } from './jwt-token.service';
import {
  ConsoleMailpitOtpProvider,
  Msg91OtpProvider,
  OTP_DELIVERY_PROVIDER,
} from './otp-delivery.provider';
import { OtpService } from './otp.service';

@Global()
@Module({
  imports: [NotificationsModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtTokenService,
    AccessTokenVerifier,
    OtpService,
    CaslAbilityFactory,
    ConsoleMailpitOtpProvider,
    Msg91OtpProvider,
    {
      provide: OTP_DELIVERY_PROVIDER,
      inject: [ConsoleMailpitOtpProvider, Msg91OtpProvider],
      useFactory: (
        consoleProvider: ConsoleMailpitOtpProvider,
        msg91Provider: Msg91OtpProvider,
      ) => (loadEnv().OTP_PROVIDER === 'msg91' ? msg91Provider : consoleProvider),
    },
  ],
  exports: [AuthService, JwtTokenService, AccessTokenVerifier, CaslAbilityFactory],
})
export class AuthModule {}
