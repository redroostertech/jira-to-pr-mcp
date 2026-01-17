/**
 * MVP Workflow Stages (5 stages)
 */
export type WorkflowStage =
  | 'ticket_import'
  | 'planning'
  | 'implementation'
  | 'qa_verification'
  | 'pr_generation';

/**
 * Workflow execution status
 */
export type WorkflowStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'completed'
  | 'failed';

/**
 * Stage execution status
 */
export type StageStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'skipped';

/**
 * Jira status mapping for workflow stages
 * Configured for Red Rooster workflow:
 * Backlog → To Do → In Progress → Ready for Review → In Review → Done
 */
export type JiraStatus =
  | 'Backlog'
  | 'To Do'
  | 'In Progress'
  | 'Ready for Review'
  | 'In Review'
  | 'Done';

/**
 * Maps workflow stages to Jira statuses
 */
export const STAGE_TO_JIRA_STATUS: Record<WorkflowStage, JiraStatus> = {
  ticket_import: 'In Progress',
  planning: 'In Progress',
  implementation: 'In Progress',
  qa_verification: 'Ready for Review',
  pr_generation: 'Done',
};

/**
 * Stage transition configuration
 */
export interface StageTransition {
  next: WorkflowStage | null;
  onFailure: 'retry' | 'abort' | WorkflowStage;
  maxRetries: number;
}

/**
 * Ordered list of workflow stages
 */
export const WORKFLOW_STAGES: WorkflowStage[] = [
  'ticket_import',
  'planning',
  'implementation',
  'qa_verification',
  'pr_generation',
];

/**
 * Stage transition rules
 */
export const STAGE_TRANSITIONS: Record<WorkflowStage, StageTransition> = {
  ticket_import: {
    next: 'planning',
    onFailure: 'abort',
    maxRetries: 3,
  },
  planning: {
    next: 'implementation',
    onFailure: 'retry',
    maxRetries: 3,
  },
  implementation: {
    next: 'qa_verification',
    onFailure: 'retry',
    maxRetries: 3,
  },
  qa_verification: {
    next: 'pr_generation',
    onFailure: 'implementation',
    maxRetries: 3,
  },
  pr_generation: {
    next: null,
    onFailure: 'retry',
    maxRetries: 3,
  },
};

/**
 * Individual stage execution history entry
 */
export interface StageHistory {
  stage: WorkflowStage;
  status: StageStatus;
  startedAt: string;
  completedAt: string | null;
  result: unknown | null;
  error: string | null;
  attempts: number;
}

/**
 * Development plan created during planning stage
 */
export interface DevelopmentPlan {
  summary: string;
  approach: string;
  filesToModify: string[];
  filesToCreate: string[];
  testStrategy: string;
  estimatedComplexity: 'low' | 'medium' | 'high';
  risks: string[];
  acceptanceCriteria: string[];
}

/**
 * Implementation result from implementation stage
 */
export interface ImplementationResult {
  filesModified: Array<{
    path: string;
    changeType: 'created' | 'modified' | 'deleted';
    linesAdded: number;
    linesRemoved: number;
  }>;
  commitHash: string | null;
  summary: string;
  notes: string[];
}

/**
 * QA verification result
 */
export interface QAResult {
  passed: boolean;
  testResults: {
    passed: number;
    failed: number;
    skipped: number;
  } | null;
  acceptanceCriteriaMet: Array<{
    criterion: string;
    met: boolean;
    evidence: string | null;
  }>;
  issues: Array<{
    severity: 'error' | 'warning' | 'info';
    message: string;
    file: string | null;
    line: number | null;
  }>;
  recommendations: string[];
}

/**
 * PR creation result
 */
export interface PRResult {
  prNumber: number;
  prUrl: string;
  state: 'open' | 'draft';
  head: string;
  base: string;
}

/**
 * Context accumulated during workflow execution
 */
export interface WorkflowContext {
  ticket: import('./jira.types.js').JiraTicket | null;
  developmentPlan: DevelopmentPlan | null;
  implementationResult: ImplementationResult | null;
  qaResult: QAResult | null;
  prResult: PRResult | null;
}

/**
 * Workflow execution options
 */
export interface WorkflowOptions {
  dryRun: boolean;
  autoRetry: boolean;
  maxRetries: number;
  requireApproval: WorkflowStage[];
}

/**
 * Approval status for human gates
 */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

/**
 * Approval request for human review
 */
export interface ApprovalRequest {
  id: string;
  workflowId: string;
  stage: WorkflowStage;
  status: ApprovalStatus;
  requestedAt: string;
  requestedBy: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  comments: string | null;
  artifacts: ApprovalArtifact[];
}

/**
 * Artifact submitted for approval review
 */
export interface ApprovalArtifact {
  type: 'plan' | 'code' | 'test_results' | 'pr_draft' | 'other';
  name: string;
  content: string;
  url?: string;
}

/**
 * Escalation configuration per stage
 */
export interface EscalationConfig {
  stage: WorkflowStage;
  escalateAfterRetries: number;
  escalateTo: string[];
  notifyVia: ('jira' | 'slack' | 'email')[];
  autoApproveAfterHours?: number;
}

/**
 * Escalation event record
 */
export interface EscalationEvent {
  id: string;
  workflowId: string;
  stage: WorkflowStage;
  reason: string;
  escalatedTo: string[];
  escalatedAt: string;
  resolvedAt: string | null;
  resolution: 'approved' | 'rejected' | 'timeout' | null;
}

/**
 * Complete workflow state
 */
export interface WorkflowState {
  workflowId: string;
  ticketKey: string;
  repositoryPath: string;
  worktreePath: string | null;
  branchName: string | null;
  currentStage: WorkflowStage;
  status: WorkflowStatus;
  stageHistory: StageHistory[];
  context: WorkflowContext;
  options: WorkflowOptions;
  pauseReason: string | null;
  errorMessage: string | null;
  pendingApproval: ApprovalRequest | null;
  escalations: EscalationEvent[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Workflow summary for listing
 */
export interface WorkflowSummary {
  workflowId: string;
  ticketKey: string;
  status: WorkflowStatus;
  currentStage: WorkflowStage;
  createdAt: string;
  updatedAt: string;
}
