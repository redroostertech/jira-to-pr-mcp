import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { logger } from '../../utils/logger.js';
import { GitOperations } from '../../integrations/github/git-operations.js';
import { GitHubClient } from '../../integrations/github/client.js';
import { getConfig } from '../../config/index.js';

let gitOps: GitOperations | null = null;
let githubClient: GitHubClient | null = null;

function getGitOperations(): GitOperations {
  if (!gitOps) {
    const config = getConfig();
    gitOps = new GitOperations(config.workflow);
  }
  return gitOps;
}

function getGitHubClient(): GitHubClient {
  if (!githubClient) {
    const config = getConfig();
    githubClient = new GitHubClient(config.github);
  }
  return githubClient;
}

/**
 * Registers Git/GitHub-related MCP tools
 */
export function registerGitTools(server: McpServer): void {
  logger.info('Registering Git tools...');

  // git_create_worktree - Create isolated worktree for ticket
  server.tool(
    'git_create_worktree',
    'Create a new git worktree for isolated development on a ticket. This creates a separate working directory with its own branch.',
    {
      ticketKey: z.string().describe('Jira ticket key for branch naming (e.g., PROJ-123)'),
      repositoryPath: z.string().describe('Path to the main git repository'),
      baseBranch: z.string().default('main').describe('Base branch to create from'),
    },
    async ({ ticketKey, repositoryPath, baseBranch }) => {
      logger.info('Creating git worktree', { ticketKey, repositoryPath, baseBranch });

      try {
        const ops = getGitOperations();
        const result = await ops.createWorktree({
          ticketKey,
          repositoryPath,
          baseBranch,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Worktree created successfully:\n- Path: ${result.worktreePath}\n- Branch: ${result.branchName}\n- Base: ${result.baseBranch}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to create git worktree', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error creating worktree: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // git_commit - Stage and commit changes
  server.tool(
    'git_commit',
    'Stage and commit changes in a worktree with a message referencing the ticket',
    {
      worktreePath: z.string().describe('Path to the worktree'),
      message: z.string().describe('Commit message'),
      ticketKey: z.string().optional().describe('Jira ticket key to reference in commit'),
      files: z.array(z.string()).optional().describe('Specific files to stage (all if omitted)'),
    },
    async ({ worktreePath, message, ticketKey, files }) => {
      logger.info('Creating git commit', { worktreePath, ticketKey });

      try {
        const ops = getGitOperations();
        const result = await ops.commit({
          worktreePath,
          message,
          ticketKey,
          files,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Commit created:\n- Hash: ${result.commitHash}\n- Message: ${result.message}\n- Files changed: ${result.filesChanged}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to create commit', { worktreePath, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error creating commit: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // git_push - Push branch to remote
  server.tool(
    'git_push',
    'Push the current branch to the remote repository',
    {
      worktreePath: z.string().describe('Path to the worktree'),
      setUpstream: z.boolean().default(true).describe('Set upstream tracking'),
    },
    async ({ worktreePath, setUpstream }) => {
      logger.info('Pushing to remote', { worktreePath });

      try {
        const ops = getGitOperations();
        const result = await ops.push({
          worktreePath,
          setUpstream,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Pushed ${result.branch} to ${result.remote} (${result.commits} commits)`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to push', { worktreePath, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error pushing: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // github_create_pr - Create pull request
  server.tool(
    'github_create_pr',
    'Create a GitHub pull request with automatic Jira ticket linking',
    {
      title: z.string().describe('PR title'),
      body: z.string().describe('PR description (markdown)'),
      head: z.string().describe('Source branch name'),
      base: z.string().default('main').describe('Target branch'),
      ticketKey: z.string().optional().describe('Jira ticket key to link'),
      draft: z.boolean().default(false).describe('Create as draft PR'),
      reviewers: z.array(z.string()).optional().describe('GitHub usernames to request review'),
    },
    async ({ title, body, head, base, ticketKey, draft, reviewers }) => {
      logger.info('Creating GitHub PR', { head, base, ticketKey });

      try {
        const client = getGitHubClient();
        const config = getConfig();

        // Add Jira link to body if provided
        let prBody = body;
        if (ticketKey) {
          const jiraUrl = `${config.jira.baseUrl}/browse/${ticketKey}`;
          prBody = `## Jira Ticket\n[${ticketKey}](${jiraUrl})\n\n${body}`;
        }

        const result = await client.createPullRequest({
          title: ticketKey ? `[${ticketKey}] ${title}` : title,
          body: prBody,
          head,
          base,
          draft,
          reviewers,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Pull request created:\n- Number: #${result.prNumber}\n- URL: ${result.prUrl}\n- State: ${result.state}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to create PR', { head, base, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error creating PR: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // github_get_pr_status - Check PR status and checks
  server.tool(
    'github_get_pr_status',
    'Get the current status of a pull request including CI checks, review status, and mergeability',
    {
      prNumber: z.number().describe('Pull request number'),
    },
    async ({ prNumber }) => {
      logger.info('Getting PR status', { prNumber });

      try {
        const client = getGitHubClient();
        const result = await client.getPullRequestStatus(prNumber);

        const statusEmoji = {
          open: '🟢',
          closed: '🔴',
          merged: '🟣',
        };

        const checksEmoji = {
          pending: '⏳',
          success: '✅',
          failure: '❌',
          neutral: '⚪',
        };

        return {
          content: [
            {
              type: 'text',
              text: `**PR #${result.prNumber} Status**\n\n` +
                `- State: ${statusEmoji[result.state] || '⚪'} ${result.state}${result.draft ? ' (draft)' : ''}\n` +
                `- Checks: ${checksEmoji[result.checksStatus as keyof typeof checksEmoji] || '⚪'} ${result.checksStatus}\n` +
                `- Mergeable: ${result.mergeable === null ? 'Unknown' : result.mergeable ? 'Yes' : 'No'}\n` +
                `- Branch: ${result.head} → ${result.base}\n` +
                `- URL: ${result.prUrl}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to get PR status', { prNumber, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error getting PR #${prNumber} status: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // git_cleanup_worktree - Remove worktree after merge
  server.tool(
    'git_cleanup_worktree',
    'Clean up a git worktree after the PR is merged. Optionally deletes the local branch.',
    {
      repositoryPath: z.string().describe('Path to the main git repository'),
      worktreePath: z.string().describe('Path to the worktree to remove'),
      deleteBranch: z.boolean().default(false).describe('Also delete the local branch'),
    },
    async ({ repositoryPath, worktreePath, deleteBranch }) => {
      logger.info('Cleaning up worktree', { repositoryPath, worktreePath, deleteBranch });

      try {
        const ops = getGitOperations();
        await ops.cleanupWorktree(repositoryPath, worktreePath, deleteBranch);

        return {
          content: [
            {
              type: 'text',
              text: `Worktree cleaned up:\n- Removed: ${worktreePath}\n- Branch deleted: ${deleteBranch ? 'Yes' : 'No'}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to cleanup worktree', { worktreePath, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error cleaning up worktree: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // git_status - Get worktree status
  server.tool(
    'git_status',
    'Get the git status of a worktree (modified, added, deleted, untracked files)',
    {
      worktreePath: z.string().describe('Path to the worktree'),
    },
    async ({ worktreePath }) => {
      logger.info('Getting git status', { worktreePath });

      try {
        const ops = getGitOperations();
        const status = await ops.getStatus(worktreePath);
        const branch = await ops.getCurrentBranch(worktreePath);

        const formatFiles = (files: string[], label: string) =>
          files.length > 0 ? `\n**${label}:**\n${files.map(f => `  • ${f}`).join('\n')}` : '';

        const hasChanges = status.modified.length + status.added.length + status.deleted.length + status.untracked.length > 0;

        return {
          content: [
            {
              type: 'text',
              text: `**Git Status** (branch: ${branch})\n` +
                (hasChanges
                  ? formatFiles(status.modified, 'Modified') +
                    formatFiles(status.added, 'Added') +
                    formatFiles(status.deleted, 'Deleted') +
                    formatFiles(status.untracked, 'Untracked')
                  : '\nWorking tree clean - no changes'),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to get git status', { worktreePath, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error getting status: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  logger.info('Git tools registered', { count: 7 });
}
