import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthenticatedUser } from '@flowpilot/contracts';
import { PrismaService } from '../database/prisma.service';
import { OIDC_TOKEN_VERIFIER, OidcTokenVerifier } from './auth.types';
import { OidcTokenVerifierService } from './oidc-token-verifier.service';

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(OIDC_TOKEN_VERIFIER)
    private readonly tokenVerifier: OidcTokenVerifier,
    @Inject(OidcTokenVerifierService)
    private readonly oidcVerifierService: OidcTokenVerifierService,
  ) {}

  public async authenticateBearerToken(token: string): Promise<AuthenticatedUser> {
    const claims = await this.tokenVerifier.verifyBearerToken(token);

    const user = await this.prisma.user.findUnique({
      where: { email: claims.email },
    });

    if (!user) {
      throw new UnauthorizedException('User account is not provisioned in FlowPilot');
    }

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      subject: claims.sub,
      issuer: claims.iss,
    };
  }

  public async devLogin(email: string): Promise<{
    accessToken: string;
    user: AuthenticatedUser;
  }> {
    const nodeEnv = process.env.NODE_ENV || 'development';
    if (nodeEnv !== 'development' && nodeEnv !== 'test') {
      throw new ForbiddenException(
        'Development login is only available in non-production environments',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new UnauthorizedException('Unknown synthetic user email');
    }

    const accessToken = await this.oidcVerifierService.signDevToken({
      sub: `dev|${user.id}`,
      email: user.email,
      name: user.name,
    });

    return {
      accessToken,
      user: {
        userId: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        subject: `dev|${user.id}`,
        issuer: 'flowpilot-local-dev',
      },
    };
  }
}
