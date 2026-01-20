import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { logger } from '../../utils/logger.js';
import { WorkflowEngine } from '../../workflow/engine.js';
import { JiraClient } from '../../integrations/jira/client.js';
import { getConfig } from '../../config/index.js';
import { getMcpImageMimeType } from '../../utils/image-utils.js';

let workflowEngine: WorkflowEngine | null = null;
let jiraClient: JiraClient | null = null;

async function getWorkflowEngine(): Promise<WorkflowEngine> {
  if (!workflowEngine) {
    const config = getConfig();
    workflowEngine = new WorkflowEngine(config);
    await workflowEngine.initialize();
  }
  return workflowEngine;
}

function getJiraClient(): JiraClient {
  if (!jiraClient) {
    const config = getConfig();
    jiraClient = new JiraClient(config.jira);
  }
  return jiraClient;
}

/**
 * Registers orchestration MCP tools for autonomous workflow execution
 */
export function registerOrchestrationTools(server: McpServer): void {
  logger.info('Registering orchestration tools...');

  // begin_development_work - Single entry point for autonomous development
  server.tool(
    'begin_development_work',
    `Start autonomous development work on a Jira ticket. This tool:
1. Fetches the Jira ticket with all details
2. Initializes the 5-stage workflow pipeline
3. Returns comprehensive instructions for Claude Code to execute all stages autonomously

Use this as the single entry point when given a ticket to implement.`,
    {
      ticketKey: z.string().describe('Jira ticket key (e.g., PROJ-123)'),
      repositoryPath: z.string().describe('Path to the git repository'),
      dryRun: z.boolean().default(false).describe('Run without making actual changes (for testing)'),
      requireApproval: z.array(z.enum(['ticket_import', 'planning', 'implementation', 'qa_verification', 'pr_generation']))
        .optional()
        .describe('Stages requiring human approval before advancing'),
    },
    async ({ ticketKey, repositoryPath, dryRun, requireApproval }) => {
      logger.info('Beginning development work', { ticketKey, repositoryPath, dryRun });

      try {
        // 1. Fetch the Jira ticket first
        const client = getJiraClient();
        const ticket = await client.getTicket(ticketKey, {
          includeAttachments: true,
          includeComments: true,
        });

        // 2. Download image attachments
        const imageResults = ticket.attachments.length > 0
          ? await client.downloadImageAttachments(ticket.attachments)
          : [];

        // 3. Start the workflow
        const engine = await getWorkflowEngine();
        const workflow = await engine.startWorkflow(ticketKey, repositoryPath, {
          dryRun,
          requireApproval: requireApproval || [],
        });

        // 4. Build comprehensive response with all stage instructions
        const approvalGates = workflow.options.requireApproval.length > 0
          ? `\n**Approval Gates:** ${workflow.options.requireApproval.join(', ')}`
          : '';

        const attachmentsList = ticket.attachments && ticket.attachments.length > 0
          ? ticket.attachments.map((a: { filename: string; url: string }) => `  - ${a.filename}: ${a.url}`).join('\n')
          : '  None';

        const response = `# Development Work Initiated

## Workflow Details
**Workflow ID:** \`${workflow.workflowId}\`
**Ticket:** ${ticketKey}
**Repository:** ${repositoryPath}
**Status:** ${workflow.status}
**Mode:** ${dryRun ? '🧪 DRY RUN (no actual changes)' : '🚀 LIVE'}${approvalGates}

---

## Ticket Information

**Summary:** ${ticket.summary}
**Status:** ${ticket.status}
**Priority:** ${ticket.priority}
**Assignee:** ${ticket.assignee || 'Unassigned'}
**Reporter:** ${ticket.reporter}

**Description:**
${ticket.description || 'No description provided'}

**Acceptance Criteria:**
${ticket.acceptanceCriteria || 'No acceptance criteria defined'}

**Attachments:**
${attachmentsList}

---

## Autonomous Execution Instructions

You are now in autonomous development mode. Execute each stage sequentially, calling \`workflow_advance\` after completing each stage.

### Stage 1: Ticket Import (Current)
**Objective:** Import and understand the ticket requirements

**Actions:**
1. ✅ Ticket already fetched (see above)
2. Review the description and acceptance criteria carefully
3. If there are attachments/screenshots, analyze them for visual requirements
4. Update Jira status to "In Progress":
   \`\`\`
   jira_update_status(ticketKey="${ticketKey}", targetStatus="In Progress")
   \`\`\`
5. Advance to planning:
   \`\`\`
   workflow_advance(workflowId="${workflow.workflowId}")
   \`\`\`

### Stage 2: Planning
**Objective:** Create a development plan and set up isolated workspace

**Actions:**
1. Analyze the codebase structure in \`${repositoryPath}\`
2. Identify files that need to be created or modified
3. Create a git worktree for isolated development:
   \`\`\`
   git_create_worktree(ticketKey="${ticketKey}", repositoryPath="${repositoryPath}")
   \`\`\`
4. Update workflow context with worktree path:
   \`\`\`
   workflow_update_context(workflowId="${workflow.workflowId}", worktreePath="<path>", branchName="<branch>")
   \`\`\`
5. Advance to implementation:
   \`\`\`
   workflow_advance(workflowId="${workflow.workflowId}")
   \`\`\`

### Stage 3: Implementation
**Objective:** Implement the feature/fix according to the plan

**Actions:**
1. Navigate to the worktree directory
2. Implement the required changes following best practices
3. Write/update tests as needed
4. Commit changes with ticket reference:
   \`\`\`
   git_commit(worktreePath="<path>", message="[${ticketKey}] <description>", ticketKey="${ticketKey}")
   \`\`\`
5. Advance to QA verification:
   \`\`\`
   workflow_advance(workflowId="${workflow.workflowId}")
   \`\`\`

### Stage 4: QA Verification
**Objective:** Verify the implementation meets acceptance criteria

**Actions:**
1. Run the test suite and verify all tests pass
2. Verify each acceptance criterion is met
3. Check for any regressions
4. Update Jira status to "Ready for Review":
   \`\`\`
   jira_update_status(ticketKey="${ticketKey}", targetStatus="Ready for Review")
   \`\`\`
5. If issues found, fix and recommit before advancing
6. Advance to PR generation:
   \`\`\`
   workflow_advance(workflowId="${workflow.workflowId}")
   \`\`\`

### Stage 5: PR Generation
**Objective:** Create pull request and finalize

**Actions:**
1. Push changes to remote:
   \`\`\`
   git_push(worktreePath="<path>")
   \`\`\`
2. Create pull request:
   \`\`\`
   github_create_pr(
     title="[${ticketKey}] <summary>",
     body="## Summary\\n<description>\\n\\n## Jira Ticket\\n${ticketKey}\\n\\n## Test Plan\\n<test steps>",
     head="<branch>",
     ticketKey="${ticketKey}"
   )
   \`\`\`
3. Update Jira status to "In Review":
   \`\`\`
   jira_update_status(ticketKey="${ticketKey}", targetStatus="In Review")
   \`\`\`
4. Finalize workflow:
   \`\`\`
   workflow_advance(workflowId="${workflow.workflowId}")
   \`\`\`

---

## Error Handling

If you encounter an error at any stage:
1. Record the failure:
   \`\`\`
   workflow_record_failure(workflowId="${workflow.workflowId}", error="<description>")
   \`\`\`
2. Attempt to fix the issue
3. Retry the stage (up to 3 attempts)
4. If unrecoverable, pause for human intervention:
   \`\`\`
   workflow_pause(workflowId="${workflow.workflowId}", reason="<reason>")
   \`\`\`

## Monitoring

Check progress anytime:
\`\`\`
workflow_status(workflowId="${workflow.workflowId}")
\`\`\`

---

**BEGIN EXECUTION: Start with Stage 1 actions above.**
`;

        // Build content array with text and images
        const content: Array<
          | { type: 'text'; text: string }
          | { type: 'image'; data: string; mimeType: string }
        > = [
          {
            type: 'text',
            text: response,
          },
        ];

        // Add downloaded images to content
        for (const result of imageResults) {
          if (result.success && result.imageContent) {
            content.push({
              type: 'image',
              data: result.imageContent.base64Data,
              mimeType: getMcpImageMimeType(result.imageContent.mimeType),
            });
            content.push({
              type: 'text',
              text: `[Attachment Image: ${result.imageContent.filename}]`,
            });
          } else if (result.error) {
            content.push({
              type: 'text',
              text: `[Image download failed: ${result.attachment.filename} - ${result.error}]`,
            });
          }
        }

        return { content };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to begin development work', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error beginning development work for ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  logger.info('Orchestration tools registered', { count: 1 });
}
