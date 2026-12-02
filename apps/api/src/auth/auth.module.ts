import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { OIDC_TOKEN_VERIFIER } from './auth.types';
import { OidcTokenVerifierService } from './oidc-token-verifier.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    OidcTokenVerifierService,
    {
      provide: OIDC_TOKEN_VERIFIER,
      useExisting: OidcTokenVerifierService,
    },
    AuthService,
    AuthGuard,
  ],
  exports: [AuthService, AuthGuard, OIDC_TOKEN_VERIFIER],
})
export class AuthModule {}
