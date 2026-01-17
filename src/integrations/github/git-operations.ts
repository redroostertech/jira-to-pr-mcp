import { simpleGit } from 'simple-git';
import { mkdir } from 'fs/promises';
import { join } from 'path';
import { logger } from '../../utils/logger.js';
import { GitError } from '../../errors/index.js';
import type { WorkflowConfig } from '../../types/config.types.js';
import type {
  WorktreeInfo,
  CommitInfo,
  PushResult,
  CreateWorktreeParams,
  CreateCommitParams,
  PushParams,
} from '../../types/github.types.js';

/**
 * Git operations handler using simple-git
 */
export class GitOperations {
  private worktreeBasePath: string;
  private defaultBaseBranch: string;

  constructor(config: WorkflowConfig) {
    this.worktreeBasePath = config.worktreeBasePath;
    this.defaultBaseBranch = config.defaultBaseBranch;
  }

  /**
   * Creates a new git worktree for isolated development
   */
  async createWorktree(params: CreateWorktreeParams): Promise<WorktreeInfo> {
    const {
      ticketKey,
      repositoryPath,
      baseBranch = this.defaultBaseBranch,
    } = params;

    const branchName = `feature/${ticketKey.toLowerCase()}`;
    const worktreePath = params.worktreePath || join(this.worktreeBasePath, ticketKey);

    try {
      logger.debug('Creating worktree', { ticketKey, repositoryPath, branchName, worktreePath });

      const git = simpleGit(repositoryPath);

      // Ensure base path exists
      await mkdir(this.worktreeBasePath, { recursive: true });

      // Fetch latest from remote
      await git.fetch('origin', baseBranch);

      // Create the worktree with a new branch
      await git.raw([
        'worktree',
        'add',
        '-b',
        branchName,
        worktreePath,
        `origin/${baseBranch}`,
      ]);

      logger.info('Created worktree', { ticketKey, worktreePath, branchName });

      return {
        worktreePath,
        branchName,
        baseBranch,
        created: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to create worktree', { ticketKey, error: message });
      throw new GitError(`Failed to create worktree: ${message}`, 'worktree', repositoryPath);
    }
  }

  /**
   * Creates a commit in the worktree
   */
  async commit(params: CreateCommitParams): Promise<CommitInfo> {
    const { worktreePath, message, ticketKey, files, coAuthors } = params;

    try {
      logger.debug('Creating commit', { worktreePath, ticketKey });

      const git = simpleGit(worktreePath);

      // Stage files
      if (files && files.length > 0) {
        await git.add(files);
      } else {
        await git.add('.');
      }

      // Build commit message
      let fullMessage = ticketKey ? `[${ticketKey}] ${message}` : message;

      // Add co-authors if provided
      if (coAuthors && coAuthors.length > 0) {
        fullMessage += '\n\n' + coAuthors.map((a) => `Co-Authored-By: ${a}`).join('\n');
      }

      // Add Claude Code co-author
      fullMessage += '\n\nCo-Authored-By: Claude Code <noreply@anthropic.com>';

      // Create commit
      const result = await git.commit(fullMessage);

      // Get commit details
      const log = await git.log({ n: 1 });
      const latestCommit = log.latest;

      const commitInfo: CommitInfo = {
        commitHash: latestCommit?.hash || result.commit || 'unknown',
        message: fullMessage.split('\n')[0],
        filesChanged: result.summary.changes,
        insertions: result.summary.insertions,
        deletions: result.summary.deletions,
      };

      logger.info('Created commit', { commitHash: commitInfo.commitHash, filesChanged: commitInfo.filesChanged });

      return commitInfo;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to create commit', { worktreePath, error: message });
      throw new GitError(`Failed to create commit: ${message}`, 'commit', worktreePath);
    }
  }

  /**
   * Pushes the current branch to remote
   */
  async push(params: PushParams): Promise<PushResult> {
    const { worktreePath, branch, force = false, setUpstream = true } = params;

    try {
      logger.debug('Pushing to remote', { worktreePath, force });

      const git = simpleGit(worktreePath);

      // Get current branch if not specified
      const currentBranch = branch || (await git.revparse(['--abbrev-ref', 'HEAD']));

      // Build push arguments
      const pushArgs: string[] = ['origin', currentBranch];
      if (setUpstream) {
        pushArgs.unshift('-u');
      }
      if (force) {
        pushArgs.unshift('--force');
      }

      await git.push(pushArgs);

      // Get number of commits pushed
      const log = await git.log({ from: `origin/${currentBranch}`, to: currentBranch });
      const commitCount = log.total;

      const result: PushResult = {
        pushed: true,
        branch: currentBranch,
        remote: 'origin',
        commits: commitCount,
      };

      logger.info('Pushed to remote', { branch: currentBranch, commits: commitCount });

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to push to remote', { worktreePath, error: message });
      throw new GitError(`Failed to push: ${message}`, 'push', worktreePath);
    }
  }

  /**
   * Gets the current branch name
   */
  async getCurrentBranch(worktreePath: string): Promise<string> {
    const git = simpleGit(worktreePath);
    return git.revparse(['--abbrev-ref', 'HEAD']);
  }

  /**
   * Gets the status of the worktree
   */
  async getStatus(worktreePath: string): Promise<{
    modified: string[];
    added: string[];
    deleted: string[];
    untracked: string[];
  }> {
    const git = simpleGit(worktreePath);
    const status = await git.status();

    return {
      modified: status.modified,
      added: status.created,
      deleted: status.deleted,
      untracked: status.not_added,
    };
  }

  /**
   * Cleans up a worktree
   */
  async cleanupWorktree(
    repositoryPath: string,
    worktreePath: string,
    deleteBranch: boolean = false
  ): Promise<void> {
    try {
      logger.debug('Cleaning up worktree', { worktreePath, deleteBranch });

      const git = simpleGit(repositoryPath);

      // Get branch name before removing worktree
      let branchName: string | null = null;
      if (deleteBranch) {
        const worktreeGit = simpleGit(worktreePath);
        branchName = await worktreeGit.revparse(['--abbrev-ref', 'HEAD']);
      }

      // Remove worktree
      await git.raw(['worktree', 'remove', worktreePath, '--force']);

      // Delete branch if requested
      if (deleteBranch && branchName) {
        await git.branch(['-D', branchName]);
      }

      logger.info('Cleaned up worktree', { worktreePath, branchDeleted: deleteBranch });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to cleanup worktree', { worktreePath, error: message });
      throw new GitError(`Failed to cleanup worktree: ${message}`, 'cleanup', worktreePath);
    }
  }
}
