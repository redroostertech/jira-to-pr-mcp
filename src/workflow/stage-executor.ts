import { logger, createWorkflowLogger } from '../utils/logger.js';
import { WorkflowStateRepository } from '../persistence/workflow-state.repository.js';
import type { WorkflowState, WorkflowStage } from '../types/workflow.types.js';
import type { AppConfig } from '../types/config.types.js';

/**
 * Context passed to stage handlers
 */
export interface StageContext {
  workflow: WorkflowState;
  config: AppConfig;
  logger: ReturnType<typeof createWorkflowLogger>;
}

/**
 * Result from a stage execution
 */
export interface StageResult {
  success: boolean;
  result?: unknown;
  error?: string;
  shouldAdvance?: boolean;
}

/**
 * Interface for stage handlers
 */
export interface StageHandler {
  /**
   * Executes the stage logic
   */
  execute(context: StageContext): Promise<StageResult>;

  /**
   * Validates that prerequisites are met before execution
   */
  validate(context: StageContext): Promise<{ valid: boolean; reason?: string }>;

  /**
   * Gets instructions for Claude Code to execute this stage
   * This is the key integration point - stages provide guidance to Claude Code
   */
  getInstructions(context: StageContext): string;
}

/**
 * Registry of stage handlers
 */
const stageHandlers: Map<WorkflowStage, StageHandler> = new Map();

/**
 * Registers a handler for a stage
 */
export function registerStageHandler(stage: WorkflowStage, handler: StageHandler): void {
  stageHandlers.set(stage, handler);
  logger.debug('Registered stage handler', { stage });
}

/**
 * Gets the handler for a stage
 */
export function getStageHandler(stage: WorkflowStage): StageHandler | undefined {
  return stageHandlers.get(stage);
}

/**
 * Stage executor - coordinates execution of workflow stages
 */
export class StageExecutor {
  private repository: WorkflowStateRepository;
  private config: AppConfig;

  constructor(config: AppConfig, repository: WorkflowStateRepository) {
    this.config = config;
    this.repository = repository;
  }

  /**
   * Gets instructions for executing the current stage
   * Returns guidance text for Claude Code to follow
   */
  async getStageInstructions(workflow: WorkflowState): Promise<string> {
    const handler = getStageHandler(workflow.currentStage);
    const workflowLogger = createWorkflowLogger(workflow.workflowId, workflow.ticketKey);

    if (!handler) {
      return this.getDefaultInstructions(workflow);
    }

    const context: StageContext = {
      workflow,
      config: this.config,
      logger: workflowLogger,
    };

    return handler.getInstructions(context);
  }

  /**
   * Validates that a stage can be executed
   */
  async validateStage(workflow: WorkflowState): Promise<{ valid: boolean; reason?: string }> {
    const handler = getStageHandler(workflow.currentStage);

    if (!handler) {
      // No handler means it's a manual stage
      return { valid: true };
    }

    const workflowLogger = createWorkflowLogger(workflow.workflowId, workflow.ticketKey);
    const context: StageContext = {
      workflow,
      config: this.config,
      logger: workflowLogger,
    };

    return handler.validate(context);
  }

  /**
   * Executes a stage (for stages with automated logic)
   */
  async executeStage(workflow: WorkflowState): Promise<StageResult> {
    const handler = getStageHandler(workflow.currentStage);
    const workflowLogger = createWorkflowLogger(workflow.workflowId, workflow.ticketKey);

    if (!handler) {
      // No automated handler - return instructions for manual execution
      return {
        success: true,
        result: {
          message: 'This stage requires manual execution by Claude Code',
          instructions: this.getDefaultInstructions(workflow),
        },
        shouldAdvance: false,
      };
    }

    const context: StageContext = {
      workflow,
      config: this.config,
      logger: workflowLogger,
    };

    // Validate first
    const validation = await handler.validate(context);
    if (!validation.valid) {
      return {
        success: false,
        error: validation.reason || 'Stage validation failed',
        shouldAdvance: false,
      };
    }

    // Log stage start
    await this.repository.logAudit(
      workflow.workflowId,
      'stage_started',
      workflow.currentStage,
      { stage: workflow.currentStage }
    );

    try {
      const result = await handler.execute(context);

      // Log stage completion
      await this.repository.logAudit(
        workflow.workflowId,
        result.success ? 'stage_completed' : 'stage_failed',
        workflow.currentStage,
        { success: result.success, error: result.error }
      );

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';

      await this.repository.logAudit(
        workflow.workflowId,
        'stage_error',
        workflow.currentStage,
        { error: message }
      );

      return {
        success: false,
        error: message,
        shouldAdvance: false,
      };
    }
  }

  /**
   * Default instructions when no handler is registered
   */
  private getDefaultInstructions(workflow: WorkflowState): string {
    const stageInstructions: Record<WorkflowStage, string> = {
      ticket_import: `
## Stage: Ticket Import

Use the \`jira_fetch_ticket\` tool to import ticket ${workflow.ticketKey}.

**Steps:**
1. Fetch the ticket: \`jira_fetch_ticket\` with ticketKey="${workflow.ticketKey}"
2. Review the ticket details, description, and acceptance criteria
3. If there are attachments/screenshots, analyze them
4. Update Jira status to "In Progress" using \`jira_update_status\`
5. Use \`workflow_advance\` to move to the planning stage

**Expected Output:**
- Full ticket context loaded into workflow
- Jira ticket moved to "In Progress"
`,

      planning: `
## Stage: Planning

Create a development plan based on the imported ticket.

**Steps:**
1. Analyze the ticket requirements and acceptance criteria
2. Review the codebase to understand existing patterns
3. Create a development plan including:
   - Summary of changes needed
   - Files to modify/create
   - Test strategy
   - Estimated complexity
   - Potential risks
4. Create a git worktree using \`git_create_worktree\` with ticketKey="${workflow.ticketKey}"
5. Update the workflow context with \`workflow_update_context\`
6. Use \`workflow_advance\` when planning is complete

**Expected Output:**
- Clear development plan
- Git worktree created for isolated development
`,

      implementation: `
## Stage: Implementation

Implement the changes according to the development plan.

**Working Directory:** ${workflow.worktreePath || 'Use git_create_worktree first'}
**Branch:** ${workflow.branchName || 'Not created yet'}

**Steps:**
1. Implement the required changes in the worktree
2. Follow existing code patterns and conventions
3. Write/update tests as needed
4. Commit changes using \`git_commit\` with ticketKey="${workflow.ticketKey}"
5. Ensure all tests pass
6. Use \`workflow_advance\` when implementation is complete

**Expected Output:**
- All code changes implemented
- Tests passing
- Clean commits with ticket reference
`,

      qa_verification: `
## Stage: QA Verification

Verify the implementation meets acceptance criteria.

**Steps:**
1. Run the test suite and verify all tests pass
2. Check each acceptance criterion from the ticket
3. Review code quality and patterns
4. Verify no regressions introduced
5. If issues found, use \`workflow_record_failure\` and fix them
6. Update Jira status to "Ready for Review" using \`jira_update_status\`
7. Use \`workflow_advance\` when verification passes

**Expected Output:**
- All tests passing
- Acceptance criteria verified
- Jira moved to "Ready for Review"
`,

      pr_generation: `
## Stage: PR Generation

Create the GitHub pull request and finalize the workflow.

**Steps:**
1. Push changes using \`git_push\` from worktree: ${workflow.worktreePath || 'Not set'}
2. Create PR using \`github_create_pr\` with:
   - title: Based on ticket summary
   - body: Include implementation details and testing done
   - head: ${workflow.branchName || 'branch name'}
   - ticketKey: "${workflow.ticketKey}"
3. Update Jira with PR link using \`jira_add_comment\`
4. Update Jira status to "In Review" using \`jira_update_status\`
5. Use \`workflow_advance\` to complete the workflow

**Expected Output:**
- PR created and linked to Jira
- Jira ticket in "In Review" status
- Workflow completed
`,
    };

    return stageInstructions[workflow.currentStage] || 'No instructions available for this stage.';
  }
}
