import { describe, expect, it } from 'vitest';
import { CreateTaskSchema, TaskStatusSchema, UpdateTaskSchema } from './index.js';

describe('Task contracts & Zod schemas', () => {
  it('defaults status to TODO on CreateTaskSchema', () => {
    const parsed = CreateTaskSchema.parse({ title: '  Review MSA  ' });
    expect(parsed.title).toBe('Review MSA');
    expect(parsed.status).toBe('TODO');
  });

  it('rejects empty title and invalid status', () => {
    expect(CreateTaskSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(TaskStatusSchema.safeParse('ARCHIVED').success).toBe(false);
  });

  it('requires at least one field on UpdateTaskSchema', () => {
    expect(UpdateTaskSchema.safeParse({}).success).toBe(false);
    expect(UpdateTaskSchema.safeParse({ status: 'DONE' }).success).toBe(true);
  });
});
