import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { logger } from '../utils/logger.js';
import { getConfig } from '../config/index.js';
import { registerJiraTools } from './tools/jira.tools.js';
import { registerGitTools } from './tools/git.tools.js';
import { registerWorkflowTools } from './tools/workflow.tools.js';
import { registerOrchestrationTools } from './tools/orchestration.tools.js';

/**
 * Creates and configures the MCP server
 */
export function createMcpServer(): McpServer {
  const config = getConfig();

  const server = new McpServer({
    name: config.mcp.serverName,
    version: config.mcp.serverVersion,
  });

  logger.info('MCP server created', {
    name: config.mcp.serverName,
    version: config.mcp.serverVersion,
  });

  return server;
}

/**
 * Registers all MCP tools with the server
 */
export function registerTools(server: McpServer): void {
  logger.info('Registering MCP tools...');

  // Register tool groups
  registerJiraTools(server);
  registerGitTools(server);
  registerWorkflowTools(server);
  registerOrchestrationTools(server);

  logger.info('All MCP tools registered');
}

/**
 * Starts the MCP server with stdio transport
 */
export async function startServer(): Promise<void> {
  const server = createMcpServer();
  registerTools(server);

  const transport = new StdioServerTransport();

  logger.info('Starting MCP server with stdio transport...');

  await server.connect(transport);

  logger.info('MCP server started and listening');

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    logger.info('Received SIGINT, shutting down...');
    await server.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.info('Received SIGTERM, shutting down...');
    await server.close();
    process.exit(0);
  });
}
