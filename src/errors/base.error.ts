/**
 * Base error class for all application errors
 */
export class BaseError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly recoverable: boolean;
  public readonly context: Record<string, unknown>;
  public readonly timestamp: string;

  constructor(
    message: string,
    code: string,
    statusCode: number = 500,
    recoverable: boolean = false,
    context: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.recoverable = recoverable;
    this.context = context;
    this.timestamp = new Date().toISOString();
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      statusCode: this.statusCode,
      recoverable: this.recoverable,
      context: this.context,
      timestamp: this.timestamp,
      stack: this.stack,
    };
  }
}

/**
 * Validation error for invalid inputs
 */
export class ValidationError extends BaseError {
  public readonly validationErrors: string[];

  constructor(message: string, errors: string[] = []) {
    super(message, 'VALIDATION_ERROR', 400, false, { errors });
    this.validationErrors = errors;
  }
}

/**
 * Not found error
 */
export class NotFoundError extends BaseError {
  constructor(resource: string, identifier: string) {
    super(
      `${resource} not found: ${identifier}`,
      'NOT_FOUND',
      404,
      false,
      { resource, identifier }
    );
  }
}

/**
 * Configuration error
 */
export class ConfigurationError extends BaseError {
  constructor(message: string, missingKeys?: string[]) {
    super(
      message,
      'CONFIGURATION_ERROR',
      500,
      false,
      { missingKeys }
    );
  }
}
