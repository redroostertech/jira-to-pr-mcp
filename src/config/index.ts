import { config as dotenvConfig } from 'dotenv';
import { z } from 'zod';
import { ConfigurationError } from '../errors/index.js';
import type { AppConfig } from '../types/config.types.js';

// Load environment variables
dotenvConfig();

/**
 * Environment variable schema for validation
 */
const envSchema = z.object({
  // Jira
  JIRA_BASE_URL: z.string().url(),
  JIRA_EMAIL: z.string().email(),
  JIRA_API_TOKEN: z.string().min(1),

  // GitHub
  GITHUB_TOKEN: z.string().min(1),
  GITHUB_OWNER: z.string().min(1),
  GITHUB_REPO: z.string().min(1),

  // Database
  DATABASE_URL: z.string().min(1),

  // Workflow
  WORKTREE_BASE_PATH: z.string().default('/tmp/jira-worktrees'),
  DEFAULT_BASE_BRANCH: z.string().default('main'),
  MAX_RETRIES: z.string().transform(Number).default('3'),
  RETRY_DELAY_MS: z.string().transform(Number).default('5000'),

  // Logging
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  LOG_PRETTY: z.string().transform((v) => v === 'true').default('false'),

  // MCP
  MCP_SERVER_NAME: z.string().default('jira-to-pr'),
  MCP_SERVER_VERSION: z.string().default('1.0.0'),
});

/**
 * Validates environment variables and returns typed config
 */
function loadConfig(): AppConfig {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const missingKeys = result.error.errors.map((e) => e.path.join('.'));
    throw new ConfigurationError(
      `Invalid configuration: ${result.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')}`,
      missingKeys
    );
  }

  const env = result.data;

  return {
    jira: {
      baseUrl: env.JIRA_BASE_URL,
      email: env.JIRA_EMAIL,
      apiToken: env.JIRA_API_TOKEN,
    },
    github: {
      token: env.GITHUB_TOKEN,
      owner: env.GITHUB_OWNER,
      repo: env.GITHUB_REPO,
    },
    database: {
      connectionString: env.DATABASE_URL,
    },
    workflow: {
      worktreeBasePath: env.WORKTREE_BASE_PATH,
      defaultBaseBranch: env.DEFAULT_BASE_BRANCH,
      maxRetries: env.MAX_RETRIES,
      retryDelayMs: env.RETRY_DELAY_MS,
    },
    log: {
      level: env.LOG_LEVEL,
      pretty: env.LOG_PRETTY,
    },
    mcp: {
      serverName: env.MCP_SERVER_NAME,
      serverVersion: env.MCP_SERVER_VERSION,
    },
  };
}

/**
 * Singleton config instance
 */
let configInstance: AppConfig | null = null;

/**
 * Gets the application configuration
 * Throws ConfigurationError if environment is invalid
 */
export function getConfig(): AppConfig {
  if (!configInstance) {
    configInstance = loadConfig();
  }
  return configInstance;
}

/**
 * Resets the config (useful for testing)
 */
export function resetConfig(): void {
  configInstance = null;
}

/**
 * Validates that all required environment variables are set
 * Returns list of missing variables
 */
export function validateEnvironment(): { valid: boolean; missing: string[] } {
  const required = [
    'JIRA_BASE_URL',
    'JIRA_EMAIL',
    'JIRA_API_TOKEN',
    'GITHUB_TOKEN',
    'GITHUB_OWNER',
    'GITHUB_REPO',
    'DATABASE_URL',
  ];

  const missing = required.filter((key) => !process.env[key]);

  return {
    valid: missing.length === 0,
    missing,
  };
}
