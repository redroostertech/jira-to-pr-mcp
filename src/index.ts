#!/usr/bin/env node

import { logger } from './utils/logger.js';
import { validateEnvironment } from './config/index.js';
import { startServer } from './mcp/server.js';

/**
 * Main entry point for the Jira-to-PR MCP Server
 */
async function main(): Promise<void> {
  logger.info('Starting Jira-to-PR MCP Server...');

  // Validate environment before starting
  const { valid, missing } = validateEnvironment();
  if (!valid) {
    logger.error('Missing required environment variables', { missing });
    logger.info('Please copy .env.example to .env and fill in the required values');
    process.exit(1);
  }

  try {
    await startServer();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Failed to start MCP server', { error: message });
    process.exit(1);
  }
}

// Handle unhandled rejections
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection', {
    reason: reason instanceof Error ? reason.message : String(reason),
  });
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', { error: error.message });
  process.exit(1);
});

// Start the server
main();
