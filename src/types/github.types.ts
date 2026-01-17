/**
 * Git worktree information
 */
export interface WorktreeInfo {
  worktreePath: string;
  branchName: string;
  baseBranch: string;
  created: boolean;
}

/**
 * Git commit information
 */
export interface CommitInfo {
  commitHash: string;
  message: string;
  filesChanged: number;
  insertions: number;
  deletions: number;
}

/**
 * Git push result
 */
export interface PushResult {
  pushed: boolean;
  branch: string;
  remote: string;
  commits: number;
}

/**
 * GitHub PR creation parameters
 */
export interface CreatePRParams {
  title: string;
  body: string;
  head: string;
  base: string;
  draft?: boolean;
  reviewers?: string[];
  labels?: string[];
}

/**
 * GitHub PR result
 */
export interface PRInfo {
  prNumber: number;
  prUrl: string;
  state: 'open' | 'closed' | 'merged';
  head: string;
  base: string;
  draft: boolean;
  mergeable: boolean | null;
}

/**
 * GitHub PR check status
 */
export interface PRCheckStatus {
  status: 'pending' | 'success' | 'failure' | 'neutral';
  checks: Array<{
    name: string;
    status: string;
    conclusion: string | null;
  }>;
}

/**
 * Parameters for creating a git worktree
 */
export interface CreateWorktreeParams {
  ticketKey: string;
  repositoryPath: string;
  baseBranch?: string;
  worktreePath?: string;
}

/**
 * Parameters for creating a git commit
 */
export interface CreateCommitParams {
  worktreePath: string;
  message: string;
  ticketKey?: string;
  files?: string[];
  coAuthors?: string[];
}

/**
 * Parameters for pushing to remote
 */
export interface PushParams {
  worktreePath: string;
  branch?: string;
  force?: boolean;
  setUpstream?: boolean;
}

/**
 * File change information
 */
export interface FileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
}
