import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { TenantContext } from '@flowpilot/contracts';
import { AuthenticatedRequest } from '../auth/auth.types';

export interface TenantRequest extends AuthenticatedRequest {
  tenantContext?: TenantContext;
}

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!request.tenantContext) {
      throw new ForbiddenException('Verified workspace tenant context is missing');
    }
    return request.tenantContext;
  },
);
