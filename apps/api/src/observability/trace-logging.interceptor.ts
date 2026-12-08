import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import * as crypto from 'crypto';
import { Response } from 'express';
import { Observable, tap } from 'rxjs';
import { TenantRequest } from '../tenancy/tenant-context.decorator';

@Injectable()
export class TraceLoggingInterceptor implements NestInterceptor {
  public intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<TenantRequest>();
    const response = http.getResponse<Response>();

    const incomingTrace = request.headers['x-trace-id'];
    const validTraceRegex = /^[a-zA-Z0-9_-]{8,64}$/;
    const traceId =
      typeof incomingTrace === 'string' && validTraceRegex.test(incomingTrace.trim())
        ? incomingTrace.trim()
        : crypto.randomUUID();

    response.setHeader('x-trace-id', traceId);
    const startMs = Date.now();
    const activeSpan = trace.getActiveSpan();
    if (activeSpan) {
      activeSpan.setAttribute('flowpilot.trace_id', traceId);
    }

    return next.handle().pipe(
      tap({
        next: () => {
          this.logRequest(request, response.statusCode, traceId, Date.now() - startMs);
        },
        error: () => {
          this.logRequest(request, response.statusCode || 500, traceId, Date.now() - startMs);
        },
      }),
    );
  }

  private logRequest(
    request: TenantRequest,
    statusCode: number,
    traceId: string,
    latencyMs: number,
  ): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    const entry = {
      level: statusCode >= 500 ? 'error' : 'info',
      service: 'flowpilot-api',
      traceId,
      method: request.method,
      path: request.route?.path ?? request.url.split('?')[0],
      statusCode,
      latencyMs,
      workspaceId: request.tenantContext?.workspaceId ?? null,
      userId: request.user?.userId ?? null,
      timestamp: new Date().toISOString(),
    };
    console.log(JSON.stringify(entry));
  }
}
