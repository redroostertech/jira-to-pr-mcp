import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { logger } from '../../utils/logger.js';
import { WorkflowEngine } from '../../workflow/engine.js';
import { getConfig } from '../../config/index.js';

let workflowEngine: WorkflowEngine | null = null;

async function getWorkflowEngine(): Promise<WorkflowEngine> {
  if (!workflowEngine) {
    const config = getConfig();
    workflowEngine = new WorkflowEngine(config);
    await workflowEngine.initialize();
  }
  return workflowEngine;
}

/**
 * Registers workflow orchestration MCP tools
 */
export function registerWorkflowTools(server: McpServer): void {
  logger.info('Registering workflow tools...');

  // workflow_start - Initialize workflow for a ticket
  server.tool(
    'workflow_start',
    'Start a new Jira-to-PR workflow for a ticket. This initializes the 5-stage pipeline: ticket_import → planning → implementation → qa_verification → pr_generation',
    {
      ticketKey: z.string().describe('Jira ticket key (e.g., PROJ-123)'),
      repositoryPath: z.string().describe('Path to the git repository'),
      dryRun: z.boolean().default(false).describe('Run without making actual changes'),
      requireApproval: z.array(z.enum(['ticket_import', 'planning', 'implementation', 'qa_verification', 'pr_generation']))
        .optional()
        .describe('Stages that require human approval before advancing (e.g., ["planning", "pr_generation"])'),
    },
    async ({ ticketKey, repositoryPath, dryRun, requireApproval }) => {
      logger.info('Starting workflow', { ticketKey, repositoryPath, dryRun, requireApproval });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.startWorkflow(ticketKey, repositoryPath, { dryRun, requireApproval });

        const approvalInfo = workflow.options.requireApproval.length > 0
          ? `\n**Approval Gates:** ${workflow.options.requireApproval.join(', ')}`
          : '';

        return {
          content: [
            {
              type: 'text',
              text: `Workflow started successfully!\n\n**Workflow ID:** ${workflow.workflowId}\n**Ticket:** ${workflow.ticketKey}\n**Status:** ${workflow.status}\n**Current Stage:** ${workflow.currentStage}${approvalInfo}\n\nUse \`workflow_get_instructions\` to see what to do next, or \`workflow_status\` to check progress.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to start workflow', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error starting workflow for ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_status - Get current workflow state
  server.tool(
    'workflow_status',
    'Get the current status and history of a workflow',
    {
      workflowId: z.string().describe('Workflow ID returned from workflow_start'),
    },
    async ({ workflowId }) => {
      logger.info('Getting workflow status', { workflowId });

      try {
        const engine = await getWorkflowEngine();
        const status = await engine.getWorkflowStatus(workflowId);

        const stageHistoryText = status.stageHistory
          .map((s) => `- **${s.stage}**: ${s.status}${s.error ? ` (Error: ${s.error})` : ''}`)
          .join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Status**\n\n**ID:** ${status.workflowId}\n**Ticket:** ${status.ticketKey}\n**Status:** ${status.status}\n**Current Stage:** ${status.currentStage}\n\n**Stage History:**\n${stageHistoryText}\n\n**Created:** ${status.createdAt}\n**Updated:** ${status.updatedAt}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to get workflow status', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error getting workflow status: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_list - List all workflows
  server.tool(
    'workflow_list',
    'List all workflows with optional filtering by status or ticket',
    {
      status: z.enum(['pending', 'running', 'paused', 'completed', 'failed']).optional().describe('Filter by status'),
      ticketKey: z.string().optional().describe('Filter by ticket key'),
      limit: z.number().default(20).describe('Maximum results to return'),
    },
    async ({ status, ticketKey, limit }) => {
      logger.info('Listing workflows', { status, ticketKey, limit });

      try {
        const engine = await getWorkflowEngine();
        const workflows = await engine.listWorkflows({ status, ticketKey, limit });

        if (workflows.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: 'No workflows found matching the criteria.',
              },
            ],
          };
        }

        const workflowsText = workflows
          .map((w) => `- **${w.workflowId}** (${w.ticketKey}): ${w.status} @ ${w.currentStage}`)
          .join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `**Workflows (${workflows.length} found)**\n\n${workflowsText}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to list workflows', { error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error listing workflows: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_advance - Advance to next stage
  server.tool(
    'workflow_advance',
    'Advance the workflow to the next stage after completing the current stage. Use this to progress through the pipeline.',
    {
      workflowId: z.string().describe('Workflow ID'),
      result: z.string().optional().describe('Optional result/summary from the completed stage'),
    },
    async ({ workflowId, result }) => {
      logger.info('Advancing workflow', { workflowId });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.advanceStage(workflowId, result ? { summary: result } : null);

        if (workflow.status === 'completed') {
          return {
            content: [
              {
                type: 'text',
                text: `**Workflow Completed!**\n\nAll stages have been completed successfully.\n\n**Workflow ID:** ${workflow.workflowId}\n**Ticket:** ${workflow.ticketKey}`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Advanced**\n\n**Current Stage:** ${workflow.currentStage}\n**Status:** ${workflow.status}\n\nContinue with the ${workflow.currentStage} stage.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to advance workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error advancing workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_pause - Pause a workflow
  server.tool(
    'workflow_pause',
    'Pause a running workflow for manual intervention or review',
    {
      workflowId: z.string().describe('Workflow ID'),
      reason: z.string().describe('Reason for pausing the workflow'),
    },
    async ({ workflowId, reason }) => {
      logger.info('Pausing workflow', { workflowId, reason });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.pauseWorkflow(workflowId, reason);

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Paused**\n\n**ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Reason:** ${reason}\n\nUse \`workflow_resume\` to continue.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to pause workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error pausing workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_resume - Resume a paused workflow
  server.tool(
    'workflow_resume',
    'Resume a paused workflow to continue execution',
    {
      workflowId: z.string().describe('Workflow ID'),
    },
    async ({ workflowId }) => {
      logger.info('Resuming workflow', { workflowId });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.resumeWorkflow(workflowId);

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Resumed**\n\n**ID:** ${workflow.workflowId}\n**Current Stage:** ${workflow.currentStage}\n**Status:** ${workflow.status}\n\nContinue with the ${workflow.currentStage} stage.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to resume workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error resuming workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_update_context - Update workflow context
  server.tool(
    'workflow_update_context',
    'Update the workflow context with data from the current stage (e.g., development plan, implementation result)',
    {
      workflowId: z.string().describe('Workflow ID'),
      worktreePath: z.string().optional().describe('Path to the git worktree'),
      branchName: z.string().optional().describe('Name of the feature branch'),
    },
    async ({ workflowId, worktreePath, branchName }) => {
      logger.info('Updating workflow context', { workflowId, worktreePath, branchName });

      try {
        const engine = await getWorkflowEngine();
        const updates: { worktreePath?: string; branchName?: string } = {};
        if (worktreePath) updates.worktreePath = worktreePath;
        if (branchName) updates.branchName = branchName;

        const workflow = await engine.updateWorkflow(workflowId, updates);

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Context Updated**\n\n**ID:** ${workflow.workflowId}\n**Worktree:** ${workflow.worktreePath || 'Not set'}\n**Branch:** ${workflow.branchName || 'Not set'}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to update workflow context', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error updating workflow context: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_record_failure - Record a stage failure
  server.tool(
    'workflow_record_failure',
    'Record a failure in the current workflow stage. This increments the retry counter and may trigger escalation.',
    {
      workflowId: z.string().describe('Workflow ID'),
      error: z.string().describe('Error message describing what failed'),
    },
    async ({ workflowId, error }) => {
      logger.info('Recording workflow failure', { workflowId, error });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.recordStageFailure(workflowId, error);

        const stageHistory = workflow.stageHistory.find(s => s.stage === workflow.currentStage);
        const attempts = stageHistory?.attempts || 0;
        const maxRetries = workflow.options.maxRetries;

        if (workflow.status === 'failed') {
          return {
            content: [
              {
                type: 'text',
                text: `**Workflow Failed**\n\n**ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Attempts:** ${attempts}/${maxRetries}\n**Error:** ${error}\n\nMax retries exceeded. Manual intervention required.`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: `**Failure Recorded**\n\n**ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Attempts:** ${attempts}/${maxRetries}\n**Error:** ${error}\n\nRetry the current stage or pause for review.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to record workflow failure', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error recording failure: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_request_approval - Request human approval for current stage
  server.tool(
    'workflow_request_approval',
    'Request human approval for the current workflow stage. Pauses the workflow until approved/rejected.',
    {
      workflowId: z.string().describe('Workflow ID'),
      requestedBy: z.string().describe('Name or ID of the requester'),
      artifacts: z.array(z.object({
        type: z.enum(['plan', 'code', 'test_results', 'pr_draft', 'other']).describe('Type of artifact'),
        name: z.string().describe('Name/title of the artifact'),
        content: z.string().describe('Content or summary of the artifact'),
        url: z.string().optional().describe('Optional URL to the artifact'),
      })).optional().describe('Artifacts to submit for review'),
    },
    async ({ workflowId, requestedBy, artifacts }) => {
      logger.info('Requesting workflow approval', { workflowId, requestedBy });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.requestApproval(workflowId, requestedBy, artifacts || []);

        return {
          content: [
            {
              type: 'text',
              text: `**Approval Requested**\n\n**Workflow ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Status:** ${workflow.status}\n**Requested by:** ${requestedBy}\n\nThe workflow is now paused awaiting approval. A Jira comment has been added.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to request approval', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error requesting approval: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_approve - Approve a pending approval request
  server.tool(
    'workflow_approve',
    'Approve a pending approval request, allowing the workflow to continue',
    {
      workflowId: z.string().describe('Workflow ID'),
      reviewedBy: z.string().describe('Name or ID of the reviewer'),
      comments: z.string().optional().describe('Optional approval comments'),
    },
    async ({ workflowId, reviewedBy, comments }) => {
      logger.info('Approving workflow', { workflowId, reviewedBy });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.approveStage(workflowId, reviewedBy, comments);

        return {
          content: [
            {
              type: 'text',
              text: `**Approval Granted**\n\n**Workflow ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Status:** ${workflow.status}\n**Approved by:** ${reviewedBy}\n\nThe workflow has resumed. Continue with the ${workflow.currentStage} stage.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to approve workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error approving workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_reject - Reject a pending approval request
  server.tool(
    'workflow_reject',
    'Reject a pending approval request. Records a failure and may trigger escalation.',
    {
      workflowId: z.string().describe('Workflow ID'),
      reviewedBy: z.string().describe('Name or ID of the reviewer'),
      reason: z.string().describe('Reason for rejection'),
    },
    async ({ workflowId, reviewedBy, reason }) => {
      logger.info('Rejecting workflow', { workflowId, reviewedBy, reason });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.rejectStage(workflowId, reviewedBy, reason);

        return {
          content: [
            {
              type: 'text',
              text: `**Approval Rejected**\n\n**Workflow ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Status:** ${workflow.status}\n**Rejected by:** ${reviewedBy}\n**Reason:** ${reason}\n\nReview the feedback and address the issues before retrying.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to reject workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error rejecting workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_escalate - Manually trigger escalation
  server.tool(
    'workflow_escalate',
    'Manually escalate a workflow to senior team members for attention',
    {
      workflowId: z.string().describe('Workflow ID'),
      reason: z.string().describe('Reason for escalation'),
    },
    async ({ workflowId, reason }) => {
      logger.info('Escalating workflow', { workflowId, reason });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.escalateWorkflow(workflowId, reason);

        const latestEscalation = workflow.escalations[workflow.escalations.length - 1];

        return {
          content: [
            {
              type: 'text',
              text: `**Workflow Escalated**\n\n**Workflow ID:** ${workflow.workflowId}\n**Stage:** ${workflow.currentStage}\n**Reason:** ${reason}\n**Escalated to:** ${latestEscalation?.escalatedTo.join(', ') || 'team-lead'}\n\nA notification has been sent. The workflow is paused pending resolution.`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to escalate workflow', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error escalating workflow: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_resolve_escalation - Resolve an escalation
  server.tool(
    'workflow_resolve_escalation',
    'Resolve an escalation by approving or rejecting the workflow continuation',
    {
      workflowId: z.string().describe('Workflow ID'),
      escalationId: z.string().describe('Escalation ID to resolve'),
      resolution: z.enum(['approved', 'rejected']).describe('Resolution decision'),
    },
    async ({ workflowId, escalationId, resolution }) => {
      logger.info('Resolving escalation', { workflowId, escalationId, resolution });

      try {
        const engine = await getWorkflowEngine();
        const workflow = await engine.resolveEscalation(workflowId, escalationId, resolution);

        return {
          content: [
            {
              type: 'text',
              text: `**Escalation Resolved**\n\n**Workflow ID:** ${workflow.workflowId}\n**Resolution:** ${resolution}\n**Status:** ${workflow.status}\n\n${resolution === 'approved' ? 'The workflow has resumed.' : 'The workflow has been marked as failed.'}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to resolve escalation', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error resolving escalation: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // workflow_get_instructions - Get stage execution instructions
  server.tool(
    'workflow_get_instructions',
    'Get detailed instructions for executing the current workflow stage',
    {
      workflowId: z.string().describe('Workflow ID'),
    },
    async ({ workflowId }) => {
      logger.info('Getting stage instructions', { workflowId });

      try {
        const engine = await getWorkflowEngine();
        const instructions = await engine.getStageInstructions(workflowId);

        return {
          content: [
            {
              type: 'text',
              text: instructions,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to get stage instructions', { workflowId, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error getting instructions: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  logger.info('Workflow tools registered', { count: 14 });
}
