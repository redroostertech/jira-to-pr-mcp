import { randomUUID } from 'crypto';
import { logger } from '../utils/logger.js';
import { WorkflowStateRepository } from '../persistence/workflow-state.repository.js';
import { JiraClient } from '../integrations/jira/client.js';
import type { AppConfig } from '../types/config.types.js';
import type {
  WorkflowState,
  WorkflowStage,
  ApprovalRequest,
  ApprovalArtifact,
  EscalationEvent,
  EscalationConfig,
} from '../types/workflow.types.js';

/**
 * Default escalation configuration per stage
 */
const DEFAULT_ESCALATION_CONFIG: EscalationConfig[] = [
  {
    stage: 'planning',
    escalateAfterRetries: 2,
    escalateTo: ['team-lead'],
    notifyVia: ['jira'],
  },
  {
    stage: 'implementation',
    escalateAfterRetries: 3,
    escalateTo: ['senior-dev', 'team-lead'],
    notifyVia: ['jira'],
  },
  {
    stage: 'qa_verification',
    escalateAfterRetries: 2,
    escalateTo: ['qa-lead'],
    notifyVia: ['jira'],
  },
  {
    stage: 'pr_generation',
    escalateAfterRetries: 2,
    escalateTo: ['team-lead'],
    notifyVia: ['jira'],
  },
];

/**
 * Manages human approval gates and escalations
 */
export class ApprovalGate {
  private repository: WorkflowStateRepository;
  private jiraClient: JiraClient | null = null;
  private config: AppConfig;
  private escalationConfig: EscalationConfig[];

  constructor(
    config: AppConfig,
    repository: WorkflowStateRepository,
    escalationConfig?: EscalationConfig[]
  ) {
    this.config = config;
    this.repository = repository;
    this.escalationConfig = escalationConfig || DEFAULT_ESCALATION_CONFIG;
  }

  /**
   * Lazily initialize Jira client
   */
  private getJiraClient(): JiraClient {
    if (!this.jiraClient) {
      this.jiraClient = new JiraClient(this.config.jira);
    }
    return this.jiraClient;
  }

  /**
   * Checks if a stage requires approval
   */
  requiresApproval(workflow: WorkflowState, stage: WorkflowStage): boolean {
    return workflow.options.requireApproval?.includes(stage) || false;
  }

  /**
   * Creates an approval request for a stage
   */
  async requestApproval(
    workflow: WorkflowState,
    requestedBy: string,
    artifacts: ApprovalArtifact[] = []
  ): Promise<ApprovalRequest> {
    const request: ApprovalRequest = {
      id: randomUUID(),
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      status: 'pending',
      requestedAt: new Date().toISOString(),
      requestedBy,
      reviewedAt: null,
      reviewedBy: null,
      comments: null,
      artifacts,
    };

    // Log to audit
    await this.repository.logAudit(
      workflow.workflowId,
      'approval_requested',
      workflow.currentStage,
      { requestId: request.id, requestedBy, artifactCount: artifacts.length }
    );

    // Post to Jira
    await this.notifyJira(workflow, request);

    logger.info('Approval requested', {
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      requestId: request.id,
    });

    return request;
  }

  /**
   * Approves a pending request
   */
  async approve(
    workflow: WorkflowState,
    reviewedBy: string,
    comments?: string
  ): Promise<ApprovalRequest> {
    if (!workflow.pendingApproval) {
      throw new Error('No pending approval request');
    }

    const request = workflow.pendingApproval;
    request.status = 'approved';
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = reviewedBy;
    request.comments = comments || null;

    await this.repository.logAudit(
      workflow.workflowId,
      'approval_granted',
      workflow.currentStage,
      { requestId: request.id, reviewedBy, comments }
    );

    // Add comment to Jira
    const jira = this.getJiraClient();
    await jira.addComment(
      workflow.ticketKey,
      `[Workflow] Stage "${workflow.currentStage}" approved by ${reviewedBy}${comments ? `\n\nComments: ${comments}` : ''}`
    );

    logger.info('Approval granted', {
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      reviewedBy,
    });

    return request;
  }

  /**
   * Rejects a pending request
   */
  async reject(
    workflow: WorkflowState,
    reviewedBy: string,
    reason: string
  ): Promise<ApprovalRequest> {
    if (!workflow.pendingApproval) {
      throw new Error('No pending approval request');
    }

    const request = workflow.pendingApproval;
    request.status = 'rejected';
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = reviewedBy;
    request.comments = reason;

    await this.repository.logAudit(
      workflow.workflowId,
      'approval_rejected',
      workflow.currentStage,
      { requestId: request.id, reviewedBy, reason }
    );

    // Add comment to Jira
    const jira = this.getJiraClient();
    await jira.addComment(
      workflow.ticketKey,
      `[Workflow] Stage "${workflow.currentStage}" rejected by ${reviewedBy}\n\nReason: ${reason}`
    );

    logger.info('Approval rejected', {
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      reviewedBy,
      reason,
    });

    return request;
  }

  /**
   * Checks if escalation is needed based on retry count
   */
  shouldEscalate(workflow: WorkflowState): boolean {
    const stageHistory = workflow.stageHistory.find(
      (s) => s.stage === workflow.currentStage
    );
    if (!stageHistory) return false;

    const config = this.getEscalationConfig(workflow.currentStage);
    if (!config) return false;

    return stageHistory.attempts >= config.escalateAfterRetries;
  }

  /**
   * Creates an escalation event
   */
  async escalate(
    workflow: WorkflowState,
    reason: string
  ): Promise<EscalationEvent> {
    const config = this.getEscalationConfig(workflow.currentStage);
    const escalateTo = config?.escalateTo || ['team-lead'];

    const event: EscalationEvent = {
      id: randomUUID(),
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      reason,
      escalatedTo: escalateTo,
      escalatedAt: new Date().toISOString(),
      resolvedAt: null,
      resolution: null,
    };

    await this.repository.logAudit(
      workflow.workflowId,
      'escalation_created',
      workflow.currentStage,
      { eventId: event.id, reason, escalatedTo: escalateTo }
    );

    // Notify via configured channels
    await this.notifyEscalation(workflow, event, config);

    logger.warn('Workflow escalated', {
      workflowId: workflow.workflowId,
      stage: workflow.currentStage,
      reason,
      escalatedTo: escalateTo,
    });

    return event;
  }

  /**
   * Resolves an escalation
   */
  async resolveEscalation(
    workflow: WorkflowState,
    escalationId: string,
    resolution: 'approved' | 'rejected'
  ): Promise<EscalationEvent | null> {
    const event = workflow.escalations.find((e) => e.id === escalationId);
    if (!event) return null;

    event.resolvedAt = new Date().toISOString();
    event.resolution = resolution;

    await this.repository.logAudit(
      workflow.workflowId,
      'escalation_resolved',
      workflow.currentStage,
      { eventId: escalationId, resolution }
    );

    return event;
  }

  /**
   * Gets escalation config for a stage
   */
  private getEscalationConfig(stage: WorkflowStage): EscalationConfig | undefined {
    return this.escalationConfig.find((c) => c.stage === stage);
  }

  /**
   * Notifies Jira about approval request
   */
  private async notifyJira(
    workflow: WorkflowState,
    request: ApprovalRequest
  ): Promise<void> {
    try {
      const jira = this.getJiraClient();

      const artifactsList = request.artifacts.length > 0
        ? `\n\n*Artifacts for review:*\n${request.artifacts.map((a) => `- ${a.name} (${a.type})`).join('\n')}`
        : '';

      await jira.addComment(
        workflow.ticketKey,
        `[Workflow] *Approval Required*\n\n` +
        `Stage: ${request.stage}\n` +
        `Requested by: ${request.requestedBy}\n` +
        `Request ID: ${request.id}${artifactsList}\n\n` +
        `Please review and approve/reject using the workflow tools.`
      );
    } catch (error) {
      logger.warn('Failed to notify Jira about approval', {
        workflowId: workflow.workflowId,
        error: error instanceof Error ? error.message : 'Unknown',
      });
    }
  }

  /**
   * Notifies about escalation via configured channels
   */
  private async notifyEscalation(
    workflow: WorkflowState,
    event: EscalationEvent,
    config?: EscalationConfig
  ): Promise<void> {
    const channels = config?.notifyVia || ['jira'];

    for (const channel of channels) {
      try {
        switch (channel) {
          case 'jira':
            await this.notifyJiraEscalation(workflow, event);
            break;
          // Future: Add slack and email notifications
          case 'slack':
            logger.debug('Slack notification not yet implemented');
            break;
          case 'email':
            logger.debug('Email notification not yet implemented');
            break;
        }
      } catch (error) {
        logger.warn(`Failed to notify via ${channel}`, {
          workflowId: workflow.workflowId,
          error: error instanceof Error ? error.message : 'Unknown',
        });
      }
    }
  }

  /**
   * Notifies Jira about escalation
   */
  private async notifyJiraEscalation(
    workflow: WorkflowState,
    event: EscalationEvent
  ): Promise<void> {
    const jira = this.getJiraClient();

    await jira.addComment(
      workflow.ticketKey,
      `[Workflow] {color:red}*ESCALATION*{color}\n\n` +
      `Stage: ${event.stage}\n` +
      `Reason: ${event.reason}\n` +
      `Escalated to: ${event.escalatedTo.join(', ')}\n` +
      `Escalation ID: ${event.id}\n\n` +
      `This workflow requires immediate attention.`
    );
  }
}
