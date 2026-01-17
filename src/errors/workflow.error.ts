import { BaseError } from './base.error.js';
import type { WorkflowStage } from '../types/workflow.types.js';

/**
 * Base workflow error
 */
export class WorkflowError extends BaseError {
  public readonly workflowId: string;
  public readonly stage: WorkflowStage | null;

  constructor(
    message: string,
    code: string,
    workflowId: string,
    stage: WorkflowStage | null = null,
    recoverable: boolean = true
  ) {
    super(message, code, 500, recoverable, { workflowId, stage });
    this.workflowId = workflowId;
    this.stage = stage;
  }
}

/**
 * Error when a stage fails to execute
 */
export class StageExecutionError extends WorkflowError {
  public readonly cause: Error | null;
  public readonly attempts: number;

  constructor(
    workflowId: string,
    stage: WorkflowStage,
    cause: Error | null,
    attempts: number = 1
  ) {
    super(
      `Stage ${stage} execution failed${cause ? `: ${cause.message}` : ''}`,
      'STAGE_EXECUTION_ERROR',
      workflowId,
      stage,
      true
    );
    this.cause = cause;
    this.attempts = attempts;
  }
}

/**
 * Error when a stage transition is invalid
 */
export class InvalidTransitionError extends WorkflowError {
  public readonly fromStage: WorkflowStage;
  public readonly toStage: WorkflowStage;

  constructor(
    workflowId: string,
    fromStage: WorkflowStage,
    toStage: WorkflowStage
  ) {
    super(
      `Invalid transition from ${fromStage} to ${toStage}`,
      'INVALID_TRANSITION',
      workflowId,
      fromStage,
      false
    );
    this.fromStage = fromStage;
    this.toStage = toStage;
  }
}

/**
 * Error when workflow is not found
 */
export class WorkflowNotFoundError extends WorkflowError {
  constructor(workflowId: string) {
    super(
      `Workflow not found: ${workflowId}`,
      'WORKFLOW_NOT_FOUND',
      workflowId,
      null,
      false
    );
  }
}

/**
 * Error when workflow is in an invalid state for the operation
 */
export class InvalidWorkflowStateError extends WorkflowError {
  public readonly currentStatus: string;
  public readonly expectedStatus: string[];

  constructor(
    workflowId: string,
    currentStatus: string,
    expectedStatus: string[]
  ) {
    super(
      `Workflow is in ${currentStatus} state, expected one of: ${expectedStatus.join(', ')}`,
      'INVALID_WORKFLOW_STATE',
      workflowId,
      null,
      false
    );
    this.currentStatus = currentStatus;
    this.expectedStatus = expectedStatus;
  }
}

/**
 * Error when max retries exceeded
 */
export class MaxRetriesExceededError extends WorkflowError {
  public readonly maxRetries: number;

  constructor(workflowId: string, stage: WorkflowStage, maxRetries: number) {
    super(
      `Max retries (${maxRetries}) exceeded for stage ${stage}`,
      'MAX_RETRIES_EXCEEDED',
      workflowId,
      stage,
      false
    );
    this.maxRetries = maxRetries;
  }
}
