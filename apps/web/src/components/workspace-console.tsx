'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AuthenticatedUser,
  RagAskResponseDto,
  TaskDto,
  TaskStatus,
  WorkspaceMemberDto,
  WorkspaceWithRoleDto,
} from '@flowpilot/contracts';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const SYNTHETIC_ACCOUNTS = [
  { email: 'alice@acme.com', label: 'Alice (Acme OWNER)' },
  { email: 'bob@acme.com', label: 'Bob (Acme MEMBER)' },
  { email: 'charlie@globex.com', label: 'Charlie (Globex OWNER)' },
  { email: 'diana@globex.com', label: 'Diana (Globex VIEWER)' },
];

async function apiFetch<T>(
  path: string,
  token: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

  if (!response.ok) {
    throw new Error(`API request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

export function WorkspaceConsole(): React.JSX.Element {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [ragQuestion, setRagQuestion] = useState('');
  const [ragAnswer, setRagAnswer] = useState<RagAskResponseDto | null>(null);
  const [ragError, setRagError] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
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

  const tasksQuery = useQuery({
    queryKey: ['workspaces', activeWorkspaceId, 'tasks', token],
    queryFn: () => apiFetch<TaskDto[]>(`/workspaces/${activeWorkspaceId}/tasks`, token!),
    enabled: Boolean(token && activeWorkspaceId),
  });

  const createTaskMutation = useMutation({
    mutationFn: (title: string) =>
      apiFetch<TaskDto>(`/workspaces/${activeWorkspaceId}/tasks`, token!, {
        method: 'POST',
        body: { title },
      }),
    onSuccess: () => {
      setNewTaskTitle('');
      setTaskError(null);
      void queryClient.invalidateQueries({
        queryKey: ['workspaces', activeWorkspaceId, 'tasks', token],
      });
    },
    onError: (err) => {
      setTaskError(err instanceof Error ? err.message : 'Failed to create task');
    },
  });

  const updateTaskStatusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
      apiFetch<TaskDto>(`/workspaces/${activeWorkspaceId}/tasks/${taskId}`, token!, {
        method: 'PATCH',
        body: { status },
      }),
    onSuccess: () => {
      setTaskError(null);
      void queryClient.invalidateQueries({
        queryKey: ['workspaces', activeWorkspaceId, 'tasks', token],
      });
    },
    onError: (err) => {
      setTaskError(err instanceof Error ? err.message : 'Failed to update task');
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (taskId: string) =>
      apiFetch<{ deleted: true; id: string }>(
        `/workspaces/${activeWorkspaceId}/tasks/${taskId}`,
        token!,
        { method: 'DELETE' },
      ),
    onSuccess: () => {
      setTaskError(null);
      void queryClient.invalidateQueries({
        queryKey: ['workspaces', activeWorkspaceId, 'tasks', token],
      });
    },
    onError: (err) => {
      setTaskError(err instanceof Error ? err.message : 'Failed to delete task');
    },
  });

  const ragAskMutation = useMutation({
    mutationFn: (question: string) =>
      apiFetch<RagAskResponseDto>(`/workspaces/${activeWorkspaceId}/rag/ask`, token!, {
        method: 'POST',
        body: { question, topK: 5 },
      }),
    onSuccess: (data) => {
      setRagError(null);
      setRagAnswer(data);
    },
    onError: (err) => {
      setRagError(err instanceof Error ? err.message : 'Failed to ask workspace documents');
    },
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

          <div style={{ marginTop: '20px' }}>
            <h4 style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Workspace Tasks</h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newTaskTitle.trim()) {
                  createTaskMutation.mutate(newTaskTitle.trim());
                }
              }}
              style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}
            >
              <input
                type="text"
                placeholder="New task title..."
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '6px',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              />
              <button type="submit" className="btn" disabled={createTaskMutation.isPending}>
                Add Task
              </button>
            </form>
            {taskError && (
              <p style={{ color: '#f87171', marginBottom: '8px', fontSize: '0.85rem' }}>
                {taskError}
              </p>
            )}
            {(tasksQuery.data ?? []).map((task) => (
              <div key={task.id} className="status-row">
                <span>{task.title}</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <select
                    value={task.status}
                    onChange={(e) =>
                      updateTaskStatusMutation.mutate({
                        taskId: task.id,
                        status: e.target.value as TaskStatus,
                      })
                    }
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="TODO">TODO</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="DONE">DONE</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => deleteTaskMutation.mutate(task.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: '24px' }}>
            <h4 style={{ fontSize: '0.9rem', marginBottom: '8px' }}>
              Ask Workspace Documents (RAG)
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (ragQuestion.trim().length >= 3) {
                  ragAskMutation.mutate(ragQuestion.trim());
                }
              }}
              style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}
            >
              <input
                type="text"
                placeholder="Ask a question about uploaded contracts..."
                value={ragQuestion}
                onChange={(e) => setRagQuestion(e.target.value)}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '6px',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              />
              <button type="submit" className="btn" disabled={ragAskMutation.isPending}>
                {ragAskMutation.isPending ? 'Searching...' : 'Ask'}
              </button>
            </form>
            {ragError && (
              <p style={{ color: '#f87171', marginBottom: '8px', fontSize: '0.85rem' }}>
                {ragError}
              </p>
            )}
            {ragAnswer && (
              <div
                style={{
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-primary)',
                }}
              >
                <p style={{ marginBottom: '8px' }}>{ragAnswer.answer}</p>
                {ragAnswer.citations.length > 0 && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    <strong>Citations:</strong>
                    {ragAnswer.citations.map((c) => (
                      <div key={`${c.documentId}:${c.pageNumber}`}>
                        {c.documentTitle} (p.{c.pageNumber}) — &ldquo;{c.snippet}&rdquo;
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
