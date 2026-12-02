import { describe, expect, it } from 'vitest';
import { AddWorkspaceMemberSchema, hasAllowedRole, hasMinimumRole, RoleSchema } from './index.js';

describe('contracts RBAC & validation schemas', () => {
  it('enforces role hierarchy from VIEWER to OWNER', () => {
    expect(hasMinimumRole('OWNER', 'VIEWER')).toBe(true);
    expect(hasMinimumRole('ADMIN', 'MEMBER')).toBe(true);
    expect(hasMinimumRole('MEMBER', 'ADMIN')).toBe(false);
    expect(hasMinimumRole('VIEWER', 'MEMBER')).toBe(false);
  });

  it('checks explicit allowed roles', () => {
    expect(hasAllowedRole('ADMIN', ['OWNER', 'ADMIN'])).toBe(true);
    expect(hasAllowedRole('MEMBER', ['OWNER', 'ADMIN'])).toBe(false);
  });

  it('validates RoleSchema and AddWorkspaceMemberSchema', () => {
    expect(RoleSchema.safeParse('OWNER').success).toBe(true);
    expect(RoleSchema.safeParse('SUPERUSER').success).toBe(false);

    const parsed = AddWorkspaceMemberSchema.parse({ email: 'alice@acme.com' });
    expect(parsed.role).toBe('MEMBER');
  });
});
