import { randomUUID } from 'crypto';
import { logger, createWorkflowLogger } from '../utils/logger.js';
import { WorkflowStateRepository } from '../persistence/workflow-state.repository.js';
import { ApprovalGate } from './approval-gate.js';
import { StageExecutor } from './stage-executor.js';
import {
  WorkflowNotFoundError,
  InvalidWorkflowStateError,
} from '../errors/index.js';
import type { AppConfig } from '../types/config.types.js';
import type {
  WorkflowState,
  WorkflowStatus,
  WorkflowStage,
  WorkflowSummary,
  WorkflowContext,
  StageHistory,
  ApprovalArtifact,
} from '../types/workflow.types.js';

/**
 * Workflow execution engine
 * Manages the lifecycle of Jira-to-PR workflows
 */
export class WorkflowEngine {
  private repository: WorkflowStateRepository;
  private approvalGate: ApprovalGate;
  private stageExecutor: StageExecutor;
  private config: AppConfig;
  private initialized: boolean = false;

  constructor(config: AppConfig) {
    this.config = config;
    this.repository = new WorkflowStateRepository(config.database);
    this.approvalGate = new ApprovalGate(config, this.repository);
    this.stageExecutor = new StageExecutor(config, this.repository);
  }

  /**
   * Initializes the workflow engine and database
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    logger.info('Initializing workflow engine...');
    await this.repository.initialize();
    this.initialized = true;
    logger.info('Workflow engine initialized');
  }

  /**
   * Starts a new workflow for a Jira ticket
   */
  async startWorkflow(
    ticketKey: string,
    repositoryPath: string,
    options: { dryRun?: boolean; requireApproval?: WorkflowStage[] } = {}
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflowId = randomUUID();
    const workflowLogger = createWorkflowLogger(workflowId, ticketKey);

    workflowLogger.info('Starting new workflow', { repositoryPath, options });

    const now = new Date().toISOString();

    const initialContext: WorkflowContext = {
      ticket: null,
      developmentPlan: null,
      implementationResult: null,
      qaResult: null,
      prResult: null,
    };

    const initialStageHistory: StageHistory[] = [
      {
        stage: 'ticket_import',
        status: 'pending',
        startedAt: now,
        completedAt: null,
        result: null,
        error: null,
        attempts: 0,
      },
    ];

    const workflow: WorkflowState = {
      workflowId,
      ticketKey,
      repositoryPath,
      worktreePath: null,
      branchName: null,
      currentStage: 'ticket_import',
      status: 'running',
      stageHistory: initialStageHistory,
      context: initialContext,
      options: {
        dryRun: options.dryRun || false,
        autoRetry: true,
        maxRetries: this.config.workflow.maxRetries,
        requireApproval: options.requireApproval || [],
      },
      pauseReason: null,
      errorMessage: null,
      pendingApproval: null,
      escalations: [],
      createdAt: now,
      updatedAt: now,
    };

    await this.repository.save(workflow);

    // Log audit entry
    await this.repository.logAudit(workflowId, 'workflow_started', 'ticket_import', {
      ticketKey,
      repositoryPath,
      options,
    });

    workflowLogger.info('Workflow created', {
      workflowId,
      status: workflow.status,
      currentStage: workflow.currentStage,
    });

    return workflow;
  }

  /**
   * Gets the current status of a workflow
   */
  async getWorkflowStatus(workflowId: string): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    return workflow;
  }

  /**
   * Lists workflows with optional filtering
   */
  async listWorkflows(filters: {
    status?: WorkflowStatus;
    ticketKey?: string;
    limit?: number;
  }): Promise<WorkflowSummary[]> {
    await this.ensureInitialized();

    return this.repository.findAll(filters);
  }

  /**
   * Updates workflow stage and context
   */
  async updateWorkflow(
    workflowId: string,
    updates: Partial<Pick<WorkflowState, 'currentStage' | 'status' | 'context' | 'worktreePath' | 'branchName' | 'errorMessage'>>
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    const updatedWorkflow: WorkflowState = {
      ...workflow,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    await this.repository.save(updatedWorkflow);

    logger.debug('Updated workflow', {
      workflowId,
      updates: Object.keys(updates),
    });

    return updatedWorkflow;
  }

  /**
   * Advances workflow to the next stage
   */
  async advanceStage(
    workflowId: string,
    result: unknown = null
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (workflow.status !== 'running') {
      throw new InvalidWorkflowStateError(workflowId, workflow.status, ['running']);
    }

    const workflowLogger = createWorkflowLogger(workflowId, workflow.ticketKey);

    // Mark current stage as completed
    const currentStageHistory = workflow.stageHistory.find(
      (s) => s.stage === workflow.currentStage
    );
    if (currentStageHistory) {
      currentStageHistory.status = 'completed';
      currentStageHistory.completedAt = new Date().toISOString();
      currentStageHistory.result = result;
    }

    // Determine next stage
    const stages: WorkflowStage[] = [
      'ticket_import',
      'planning',
      'implementation',
      'qa_verification',
      'pr_generation',
    ];
    const currentIndex = stages.indexOf(workflow.currentStage);
    const nextStage = stages[currentIndex + 1];

    if (!nextStage) {
      // Workflow complete
      workflow.status = 'completed';
      workflow.updatedAt = new Date().toISOString();
      await this.repository.save(workflow);

      workflowLogger.info('Workflow completed', { workflowId });
      return workflow;
    }

    // Initialize next stage
    workflow.currentStage = nextStage;
    workflow.stageHistory.push({
      stage: nextStage,
      status: 'in_progress',
      startedAt: new Date().toISOString(),
      completedAt: null,
      result: null,
      error: null,
      attempts: 0,
    });
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    workflowLogger.info('Advanced to next stage', {
      previousStage: stages[currentIndex],
      nextStage,
    });

    return workflow;
  }

  /**
   * Records a stage failure
   */
  async recordStageFailure(
    workflowId: string,
    error: string
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    const workflowLogger = createWorkflowLogger(workflowId, workflow.ticketKey);

    // Update current stage history
    const currentStageHistory = workflow.stageHistory.find(
      (s) => s.stage === workflow.currentStage
    );
    if (currentStageHistory) {
      currentStageHistory.attempts += 1;
      currentStageHistory.error = error;

      // Check if max retries exceeded
      if (currentStageHistory.attempts >= workflow.options.maxRetries) {
        currentStageHistory.status = 'failed';
        currentStageHistory.completedAt = new Date().toISOString();
        workflow.status = 'failed';
        workflow.errorMessage = `Stage ${workflow.currentStage} failed after ${currentStageHistory.attempts} attempts: ${error}`;
      }
    }

    workflow.updatedAt = new Date().toISOString();
    await this.repository.save(workflow);

    workflowLogger.warn('Stage failure recorded', {
      stage: workflow.currentStage,
      error,
      attempts: currentStageHistory?.attempts,
    });

    return workflow;
  }

  /**
   * Pauses a workflow
   */
  async pauseWorkflow(workflowId: string, reason: string): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (workflow.status !== 'running') {
      throw new InvalidWorkflowStateError(workflowId, workflow.status, ['running']);
    }

    workflow.status = 'paused';
    workflow.pauseReason = reason;
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    logger.info('Workflow paused', { workflowId, reason });

    return workflow;
  }

  /**
   * Resumes a paused workflow
   */
  async resumeWorkflow(workflowId: string): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (workflow.status !== 'paused') {
      throw new InvalidWorkflowStateError(workflowId, workflow.status, ['paused']);
    }

    workflow.status = 'running';
    workflow.pauseReason = null;
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    logger.info('Workflow resumed', { workflowId });

    return workflow;
  }

  /**
   * Requests approval for the current stage
   */
  async requestApproval(
    workflowId: string,
    requestedBy: string,
    artifacts: ApprovalArtifact[] = []
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (workflow.status !== 'running') {
      throw new InvalidWorkflowStateError(workflowId, workflow.status, ['running']);
    }

    const request = await this.approvalGate.requestApproval(workflow, requestedBy, artifacts);

    workflow.pendingApproval = request;
    workflow.status = 'paused';
    workflow.pauseReason = `Awaiting approval for stage: ${workflow.currentStage}`;
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    return workflow;
  }

  /**
   * Approves a pending approval request
   */
  async approveStage(
    workflowId: string,
    reviewedBy: string,
    comments?: string
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (!workflow.pendingApproval) {
      throw new Error('No pending approval request for this workflow');
    }

    await this.approvalGate.approve(workflow, reviewedBy, comments);

    workflow.pendingApproval = null;
    workflow.status = 'running';
    workflow.pauseReason = null;
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    logger.info('Stage approved', { workflowId, stage: workflow.currentStage, reviewedBy });

    return workflow;
  }

  /**
   * Rejects a pending approval request
   */
  async rejectStage(
    workflowId: string,
    reviewedBy: string,
    reason: string
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    if (!workflow.pendingApproval) {
      throw new Error('No pending approval request for this workflow');
    }

    await this.approvalGate.reject(workflow, reviewedBy, reason);

    // Record as failure and check for escalation
    await this.recordStageFailure(workflowId, `Rejected by ${reviewedBy}: ${reason}`);

    // Clear pending approval
    const updatedWorkflow = await this.repository.findById(workflowId);
    if (updatedWorkflow) {
      updatedWorkflow.pendingApproval = null;
      await this.repository.save(updatedWorkflow);
      return updatedWorkflow;
    }

    return workflow;
  }

  /**
   * Triggers escalation for the current stage
   */
  async escalateWorkflow(
    workflowId: string,
    reason: string
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    const event = await this.approvalGate.escalate(workflow, reason);

    workflow.escalations.push(event);
    workflow.status = 'paused';
    workflow.pauseReason = `Escalated: ${reason}`;
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    logger.warn('Workflow escalated', { workflowId, reason });

    return workflow;
  }

  /**
   * Resolves an escalation
   */
  async resolveEscalation(
    workflowId: string,
    escalationId: string,
    resolution: 'approved' | 'rejected'
  ): Promise<WorkflowState> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    await this.approvalGate.resolveEscalation(workflow, escalationId, resolution);

    if (resolution === 'approved') {
      workflow.status = 'running';
      workflow.pauseReason = null;
    } else {
      workflow.status = 'failed';
      workflow.errorMessage = 'Escalation resolved with rejection';
    }
    workflow.updatedAt = new Date().toISOString();

    await this.repository.save(workflow);

    return workflow;
  }

  /**
   * Gets stage execution instructions for Claude Code
   */
  async getStageInstructions(workflowId: string): Promise<string> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    return this.stageExecutor.getStageInstructions(workflow);
  }

  /**
   * Checks if approval should be requested based on configuration
   */
  async checkApprovalRequired(workflowId: string): Promise<boolean> {
    await this.ensureInitialized();

    const workflow = await this.repository.findById(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    return this.approvalGate.requiresApproval(workflow, workflow.currentStage);
  }

  /**
   * Ensures the engine is initialized
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }
  }

  /**
   * Closes the workflow engine
   */
  async close(): Promise<void> {
    await this.repository.close();
    this.initialized = false;
    logger.info('Workflow engine closed');
  }
}
