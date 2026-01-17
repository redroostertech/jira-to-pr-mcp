import { Octokit } from '@octokit/rest';
import { logger } from '../../utils/logger.js';
import { GitHubError } from '../../errors/index.js';
import type { GitHubConfig } from '../../types/config.types.js';
import type { CreatePRParams, PRInfo } from '../../types/github.types.js';

/**
 * GitHub API client wrapper
 */
export class GitHubClient {
  private octokit: Octokit;
  private owner: string;
  private repo: string;

  constructor(config: GitHubConfig) {
    this.owner = config.owner;
    this.repo = config.repo;
    this.octokit = new Octokit({
      auth: config.token,
    });
  }

  /**
   * Creates a pull request
   */
  async createPullRequest(params: CreatePRParams): Promise<PRInfo> {
    const { title, body, head, base, draft = false, reviewers } = params;

    try {
      logger.debug('Creating pull request', { head, base, draft });

      const response = await this.octokit.pulls.create({
        owner: this.owner,
        repo: this.repo,
        title,
        body,
        head,
        base,
        draft,
      });

      const pr = response.data;

      // Request reviewers if provided
      if (reviewers && reviewers.length > 0) {
        try {
          await this.octokit.pulls.requestReviewers({
            owner: this.owner,
            repo: this.repo,
            pull_number: pr.number,
            reviewers,
          });
          logger.debug('Requested reviewers', { prNumber: pr.number, reviewers });
        } catch (reviewError) {
          // Log but don't fail if reviewer request fails
          logger.warn('Failed to request reviewers', {
            prNumber: pr.number,
            error: reviewError instanceof Error ? reviewError.message : 'Unknown',
          });
        }
      }

      const result: PRInfo = {
        prNumber: pr.number,
        prUrl: pr.html_url,
        state: pr.draft ? 'open' : (pr.state as 'open' | 'closed' | 'merged'),
        head: pr.head.ref,
        base: pr.base.ref,
        draft: pr.draft || false,
        mergeable: pr.mergeable,
      };

      logger.info('Created pull request', { prNumber: result.prNumber, prUrl: result.prUrl });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      const statusCode = (error as { status?: number }).status || 500;
      logger.error('Failed to create pull request', { head, base, error: message });
      throw new GitHubError(
        `Failed to create pull request: ${message}`,
        statusCode,
        `${this.owner}/${this.repo}`
      );
    }
  }

  /**
   * Gets pull request status including checks
   */
  async getPullRequestStatus(prNumber: number): Promise<PRInfo & { checksStatus: string }> {
    try {
      logger.debug('Getting pull request status', { prNumber });

      const [prResponse, checksResponse] = await Promise.all([
        this.octokit.pulls.get({
          owner: this.owner,
          repo: this.repo,
          pull_number: prNumber,
        }),
        this.octokit.checks.listForRef({
          owner: this.owner,
          repo: this.repo,
          ref: `refs/pull/${prNumber}/head`,
        }),
      ]);

      const pr = prResponse.data;
      const checks = checksResponse.data.check_runs;

      // Determine overall checks status
      let checksStatus = 'pending';
      if (checks.length > 0) {
        const allComplete = checks.every((c) => c.status === 'completed');
        if (allComplete) {
          const anyFailed = checks.some(
            (c) => c.conclusion === 'failure' || c.conclusion === 'cancelled'
          );
          checksStatus = anyFailed ? 'failure' : 'success';
        }
      }

      return {
        prNumber: pr.number,
        prUrl: pr.html_url,
        state: pr.merged
          ? 'merged'
          : (pr.state as 'open' | 'closed'),
        head: pr.head.ref,
        base: pr.base.ref,
        draft: pr.draft || false,
        mergeable: pr.mergeable,
        checksStatus,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to get pull request status', { prNumber, error: message });
      throw new GitHubError(
        `Failed to get PR #${prNumber} status: ${message}`,
        500,
        `${this.owner}/${this.repo}`
      );
    }
  }

  /**
   * Adds labels to a pull request
   */
  async addLabels(prNumber: number, labels: string[]): Promise<void> {
    try {
      await this.octokit.issues.addLabels({
        owner: this.owner,
        repo: this.repo,
        issue_number: prNumber,
        labels,
      });
      logger.debug('Added labels to PR', { prNumber, labels });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.warn('Failed to add labels to PR', { prNumber, error: message });
    }
  }
}
