export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
}

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
}

export interface DatabaseConfig {
  connectionString: string;
}

export interface WorkflowConfig {
  worktreeBasePath: string;
  defaultBaseBranch: string;
  maxRetries: number;
  retryDelayMs: number;
}

export interface LogConfig {
  level: 'debug' | 'info' | 'warn' | 'error';
  pretty: boolean;
}

export interface McpConfig {
  serverName: string;
  serverVersion: string;
}

export interface AppConfig {
  jira: JiraConfig;
  github: GitHubConfig;
  database: DatabaseConfig;
  workflow: WorkflowConfig;
  log: LogConfig;
  mcp: McpConfig;
}
