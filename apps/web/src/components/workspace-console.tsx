'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AuthenticatedUser, WorkspaceMemberDto, WorkspaceWithRoleDto } from '@flowpilot/contracts';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const SYNTHETIC_ACCOUNTS = [
  { email: 'alice@acme.com', label: 'Alice (Acme OWNER)' },
  { email: 'bob@acme.com', label: 'Bob (Acme MEMBER)' },
  { email: 'charlie@globex.com', label: 'Charlie (Globex OWNER)' },
  { email: 'diana@globex.com', label: 'Diana (Globex VIEWER)' },
];

async function apiFetch<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`API request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

export function WorkspaceConsole(): React.JSX.Element {
  const [token, setToken] = useState<string | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const meQuery = useQuery({
    queryKey: ['auth', 'me', token],
    queryFn: () => apiFetch<AuthenticatedUser>('/auth/me', token!),
    enabled: Boolean(token),
  });

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', token],
    queryFn: () => apiFetch<WorkspaceWithRoleDto[]>('/workspaces', token!),
    enabled: Boolean(token),
  });

  const activeWorkspaceId = selectedWorkspaceId ?? workspacesQuery.data?.[0]?.id ?? null;

  const membersQuery = useQuery({
    queryKey: ['workspaces', activeWorkspaceId, 'members', token],
    queryFn: () =>
      apiFetch<WorkspaceMemberDto[]>(`/workspaces/${activeWorkspaceId}/members`, token!),
    enabled: Boolean(token && activeWorkspaceId),
  });

  const handleDevLogin = async (email: string): Promise<void> => {
    setIsLoggingIn(true);
    setLoginError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/dev-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!response.ok) {
        throw new Error(`Login failed (${response.status})`);
      }
      const data = (await response.json()) as { accessToken: string };
      setSelectedWorkspaceId(null);
      setToken(data.accessToken);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <section className="card" style={{ marginBottom: '24px' }}>
      <div className="card-title">
        <h3>Workspace Session &amp; RBAC Console</h3>
        <span className="badge">{token ? 'Authenticated' : 'Signed Out'}</span>
      </div>

      {!token ? (
        <div style={{ marginTop: '12px' }}>
          <p style={{ marginBottom: '12px' }}>
            Sign in with a synthetic development account to test server-side workspace scoping and
            RBAC:
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {SYNTHETIC_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                className="btn btn-secondary"
                disabled={isLoggingIn}
                onClick={() => void handleDevLogin(account.email)}
              >
                {account.label}
              </button>
            ))}
          </div>
          {loginError && (
            <p style={{ color: '#f87171', marginTop: '10px', fontSize: '0.85rem' }}>{loginError}</p>
          )}
        </div>
      ) : (
        <div style={{ marginTop: '12px' }}>
          <div className="status-row">
            <span style={{ color: 'var(--text-secondary)' }}>Signed in as</span>
            <span>
              {meQuery.data?.email ?? 'Loading...'} ({meQuery.data?.userId ?? '...'})
            </span>
          </div>

          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <label htmlFor="workspace-select" style={{ color: 'var(--text-secondary)' }}>
              Workspace:
            </label>
            <select
              id="workspace-select"
              value={activeWorkspaceId ?? ''}
              onChange={(e) => setSelectedWorkspaceId(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              {(workspacesQuery.data ?? []).map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setToken(null);
                setSelectedWorkspaceId(null);
              }}
            >
              Sign Out
            </button>
          </div>

          {membersQuery.data && (
            <div style={{ marginTop: '16px' }}>
              <h4 style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Workspace Members</h4>
              {membersQuery.data.map((member) => (
                <div key={member.id} className="status-row">
                  <span>{member.user?.email ?? member.userId}</span>
                  <span className="badge">{member.role}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
