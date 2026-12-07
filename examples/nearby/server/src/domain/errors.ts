/** Base class for expected, mapped-to-HTTP domain failures. */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;
}

export class NotFoundError extends DomainError {
  readonly code = 'not_found';
  readonly httpStatus = 404;
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`);
  }
}

export class ValidationError extends DomainError {
  readonly code = 'validation_error';
  readonly httpStatus = 422;
  readonly details: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.details = details;
  }
}

export class ConflictError extends DomainError {
  readonly code = 'conflict';
  readonly httpStatus = 409;
}

export class AuthError extends DomainError {
  readonly code = 'unauthorized';
  readonly httpStatus = 401;
}

export class ForbiddenError extends DomainError {
  readonly code = 'forbidden';
  readonly httpStatus = 403;
}
