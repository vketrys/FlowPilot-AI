import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, JWTPayload, jwtVerify, SignJWT } from 'jose';
import { OidcTokenVerifier, VerifiedOidcClaims } from './auth.types';

const MIN_DEV_SECRET_LENGTH = 32;

@Injectable()
export class OidcTokenVerifierService implements OidcTokenVerifier {
  private remoteJwks?: ReturnType<typeof createRemoteJWKSet>;

  public isDevAuthEnabled(): boolean {
    const nodeEnv = process.env.NODE_ENV;
    return (
      process.env.ALLOW_DEV_AUTH === 'true' && (nodeEnv === 'development' || nodeEnv === 'test')
    );
  }

  public async verifyBearerToken(token: string): Promise<VerifiedOidcClaims> {
    const issuerUrl = process.env.OIDC_ISSUER_URL;
    const audience = process.env.OIDC_AUDIENCE || 'flowpilot-api';

    if (issuerUrl) {
      return this.verifyWithRemoteJwks(token, issuerUrl, audience);
    }

    if (!this.isDevAuthEnabled()) {
      throw new UnauthorizedException('OIDC authentication is required');
    }

    return this.verifyDevToken(token, audience);
  }

  public async signDevToken(payload: {
    sub: string;
    email: string;
    name?: string | null;
  }): Promise<string> {
    if (!this.isDevAuthEnabled()) {
      throw new UnauthorizedException('Dev token signing is disabled');
    }

    const secret = this.getDevSecret();
    const audience = process.env.OIDC_AUDIENCE || 'flowpilot-api';

    return new SignJWT({
      email: payload.email,
      email_verified: true,
      ...(payload.name ? { name: payload.name } : {}),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(payload.sub)
      .setIssuer('flowpilot-local-dev')
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(secret);
  }

  private async verifyWithRemoteJwks(
    token: string,
    issuerUrl: string,
    audience: string,
  ): Promise<VerifiedOidcClaims> {
    try {
      const jwksUri =
        process.env.OIDC_JWKS_URI || `${issuerUrl.replace(/\/$/, '')}/.well-known/jwks.json`;

      if (process.env.NODE_ENV === 'production') {
        if (!issuerUrl.startsWith('https://') || !jwksUri.startsWith('https://')) {
          throw new UnauthorizedException('OIDC issuer and JWKS URI must use HTTPS in production');
        }
      }

      if (!this.remoteJwks) {
        this.remoteJwks = createRemoteJWKSet(new URL(jwksUri));
      }

      const { payload } = await jwtVerify(token, this.remoteJwks, {
        issuer: issuerUrl,
        audience,
        algorithms: ['RS256', 'ES256'],
      });

      return this.extractClaims(payload, issuerUrl);
    } catch {
      throw new UnauthorizedException('Invalid or expired OIDC token');
    }
  }

  private async verifyDevToken(token: string, audience: string): Promise<VerifiedOidcClaims> {
    try {
      const { payload } = await jwtVerify(token, this.getDevSecret(), {
        issuer: 'flowpilot-local-dev',
        audience,
        algorithms: ['HS256'],
      });

      return this.extractClaims(payload, 'flowpilot-local-dev');
    } catch {
      throw new UnauthorizedException('Invalid or expired authentication token');
    }
  }

  private getDevSecret(): Uint8Array {
    const raw = process.env.OIDC_DEV_SECRET;
    if (!raw || raw.length < MIN_DEV_SECRET_LENGTH) {
      throw new UnauthorizedException(
        `OIDC_DEV_SECRET must be explicitly configured (min ${MIN_DEV_SECRET_LENGTH} chars) when ALLOW_DEV_AUTH=true`,
      );
    }
    return new TextEncoder().encode(raw);
  }

  private extractClaims(payload: JWTPayload, fallbackIssuer: string): VerifiedOidcClaims {
    const sub = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const iss = typeof payload.iss === 'string' ? payload.iss : fallbackIssuer;
    const emailVerified = payload.email_verified === true;
    const name = typeof payload.name === 'string' ? payload.name : undefined;

    if (!sub || !email) {
      throw new UnauthorizedException('Token missing required subject or email claim');
    }

    if (!emailVerified) {
      throw new UnauthorizedException('Email must be verified by identity provider');
    }

    return { sub, iss, email, emailVerified, name };
  }
}
