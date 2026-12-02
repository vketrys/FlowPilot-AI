import { AuthenticatedUser } from '@flowpilot/contracts';
import { Request } from 'express';

export const OIDC_TOKEN_VERIFIER = Symbol('OIDC_TOKEN_VERIFIER');

export interface VerifiedOidcClaims {
  readonly sub: string;
  readonly iss: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly name?: string;
}

export interface OidcTokenVerifier {
  verifyBearerToken(token: string): Promise<VerifiedOidcClaims>;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
