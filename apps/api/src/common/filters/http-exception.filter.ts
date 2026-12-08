import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { ApiErrorEnvelope } from '@flowpilot/contracts';
import { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  public catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const resBody = exception.getResponse();

      if (typeof resBody === 'string') {
        message = resBody;
        code = this.statusToCode(status);
      } else if (typeof resBody === 'object' && resBody !== null) {
        const record = resBody as Record<string, unknown>;
        code = typeof record.code === 'string' ? record.code : this.statusToCode(status);
        message =
          typeof record.message === 'string'
            ? record.message
            : Array.isArray(record.message)
              ? record.message.join(', ')
              : exception.message;
        details = record.details;
      }
    }

    if (
      process.env.NODE_ENV !== 'test' &&
      (status === HttpStatus.UNAUTHORIZED ||
        status === HttpStatus.FORBIDDEN ||
        status >= HttpStatus.INTERNAL_SERVER_ERROR)
    ) {
      console.error(
        JSON.stringify({
          level: status >= 500 ? 'error' : 'warn',
          service: 'flowpilot-api',
          event: 'http.exception',
          statusCode: status,
          code,
          timestamp: new Date().toISOString(),
        }),
      );
    }

    const envelope: ApiErrorEnvelope = {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        timestamp: new Date().toISOString(),
      },
    };

    response.status(status).json(envelope);
  }

  private statusToCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'BAD_REQUEST';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHORIZED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      default:
        return 'HTTP_ERROR';
    }
  }
}
