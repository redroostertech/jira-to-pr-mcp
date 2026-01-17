import { BaseError } from './base.error.js';

/**
 * Base integration error for external service failures
 */
export class IntegrationError extends BaseError {
  public readonly integration: string;

  constructor(
    message: string,
    code: string,
    integration: string,
    statusCode: number = 500,
    recoverable: boolean = true
  ) {
    super(message, code, statusCode, recoverable, { integration });
    this.integration = integration;
  }
}

/**
 * Jira API error
 */
export class JiraError extends IntegrationError {
  public readonly ticketKey: string | null;

  constructor(
    message: string,
    statusCode: number = 500,
    ticketKey: string | null = null
  ) {
    const recoverable = statusCode !== 401 && statusCode !== 403;
    super(
      message,
      'JIRA_ERROR',
      'jira',
      statusCode,
      recoverable
    );
    this.ticketKey = ticketKey;
  }
}

/**
 * GitHub API error
 */
export class GitHubError extends IntegrationError {
  public readonly repo: string | null;

  constructor(
    message: string,
    statusCode: number = 500,
    repo: string | null = null
  ) {
    const recoverable = statusCode !== 401 && statusCode !== 403;
    super(
      message,
      'GITHUB_ERROR',
      'github',
      statusCode,
      recoverable
    );
    this.repo = repo;
  }
}

/**
 * Git operation error
 */
export class GitError extends IntegrationError {
  public readonly operation: string;
  public readonly path: string | null;

  constructor(
    message: string,
    operation: string,
    path: string | null = null
  ) {
    super(
      message,
      'GIT_ERROR',
      'git',
      500,
      true
    );
    this.operation = operation;
    this.path = path;
  }
}

/**
 * Database error
 */
export class DatabaseError extends IntegrationError {
  public readonly query: string | null;

  constructor(
    message: string,
    query: string | null = null,
    recoverable: boolean = true
  ) {
    super(
      message,
      'DATABASE_ERROR',
      'database',
      500,
      recoverable
    );
    this.query = query;
  }
}
