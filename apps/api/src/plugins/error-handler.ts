import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { sendError } from '../lib/response';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(
    (error: FastifyError | AppError | ZodError, request: FastifyRequest, reply: FastifyReply) => {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message, error.details);
      }

      if (error instanceof ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request payload', error.flatten());
      }

      const statusCode = error.statusCode ?? 500;
      if (statusCode >= 500) {
        request.log.error({ err: error }, 'Unhandled server error');
        return sendError(
          reply,
          500,
          'INTERNAL_SERVER_ERROR',
          'An unexpected internal error occurred'
        );
      }

      return sendError(
        reply,
        statusCode,
        error.code ?? 'REQUEST_ERROR',
        error.message || 'Request failed'
      );
    }
  );

  app.setNotFoundHandler((_request, reply) => {
    return sendError(reply, 404, 'NOT_FOUND', 'The requested resource was not found');
  });
}
