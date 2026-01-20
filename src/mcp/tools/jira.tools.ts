import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { logger } from '../../utils/logger.js';
import { JiraClient } from '../../integrations/jira/client.js';
import { getConfig } from '../../config/index.js';
import { getMcpImageMimeType } from '../../utils/image-utils.js';

let jiraClient: JiraClient | null = null;

function getJiraClient(): JiraClient {
  if (!jiraClient) {
    const config = getConfig();
    jiraClient = new JiraClient(config.jira);
  }
  return jiraClient;
}

/**
 * Registers Jira-related MCP tools
 */
export function registerJiraTools(server: McpServer): void {
  logger.info('Registering Jira tools...');

  // jira_fetch_ticket - Fetch ticket with details
  server.tool(
    'jira_fetch_ticket',
    'Fetch a Jira ticket with all details including description, attachments, comments, and acceptance criteria',
    {
      ticketKey: z.string().describe('Jira ticket key (e.g., PROJ-123)'),
      includeAttachments: z.boolean().default(true).describe('Include attachments and screenshots'),
      includeComments: z.boolean().default(true).describe('Include ticket comments'),
      includeImages: z.boolean().default(true).describe('Download and include image attachments as ImageContent'),
    },
    async ({ ticketKey, includeAttachments, includeComments, includeImages }) => {
      logger.info('Fetching Jira ticket', { ticketKey, includeImages });

      try {
        const client = getJiraClient();
        const ticket = await client.getTicket(ticketKey, {
          includeAttachments,
          includeComments,
        });

        // Build response content array
        const content: Array<
          | { type: 'text'; text: string }
          | { type: 'image'; data: string; mimeType: string }
        > = [
          {
            type: 'text',
            text: JSON.stringify(ticket, null, 2),
          },
        ];

        // Download and include image attachments if requested
        if (includeImages && includeAttachments && ticket.attachments.length > 0) {
          logger.info('Downloading image attachments', {
            ticketKey,
            attachmentCount: ticket.attachments.length,
          });

          const downloadResults = await client.downloadImageAttachments(
            ticket.attachments
          );

          // Add successful downloads as ImageContent blocks
          for (const result of downloadResults) {
            if (result.success && result.imageContent) {
              content.push({
                type: 'image',
                data: result.imageContent.base64Data,
                mimeType: getMcpImageMimeType(result.imageContent.mimeType),
              });
              content.push({
                type: 'text',
                text: `[Image: ${result.imageContent.filename}]`,
              });
            } else if (result.skipped) {
              logger.debug('Skipped attachment', {
                filename: result.attachment.filename,
                reason: result.skipReason,
              });
            } else if (result.error) {
              content.push({
                type: 'text',
                text: `[Image download failed: ${result.attachment.filename} - ${result.error}]`,
              });
            }
          }
        }

        return { content };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to fetch Jira ticket', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error fetching ticket ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // jira_update_status - Transition ticket status
  server.tool(
    'jira_update_status',
    'Transition a Jira ticket to a new status (Backlog, To Do, In Progress, Ready for Review, In Review, Done)',
    {
      ticketKey: z.string().describe('Jira ticket key'),
      targetStatus: z.enum(['Backlog', 'To Do', 'In Progress', 'Ready for Review', 'In Review', 'Done']).describe('Target status'),
      comment: z.string().optional().describe('Optional comment for the transition'),
    },
    async ({ ticketKey, targetStatus, comment }) => {
      logger.info('Updating Jira ticket status', { ticketKey, targetStatus });

      try {
        const client = getJiraClient();
        await client.transitionTicket(ticketKey, targetStatus, comment);

        return {
          content: [
            {
              type: 'text',
              text: `Ticket ${ticketKey} transitioned to "${targetStatus}"${comment ? ` with comment: ${comment}` : ''}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to update Jira ticket status', { ticketKey, targetStatus, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error updating ticket ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // jira_add_comment - Add comment to ticket
  server.tool(
    'jira_add_comment',
    'Add a comment to a Jira ticket. Use this to update stakeholders on progress.',
    {
      ticketKey: z.string().describe('Jira ticket key'),
      comment: z.string().describe('Comment text (supports Jira wiki markup)'),
    },
    async ({ ticketKey, comment }) => {
      logger.info('Adding comment to Jira ticket', { ticketKey });

      try {
        const client = getJiraClient();
        await client.addComment(ticketKey, comment);

        return {
          content: [
            {
              type: 'text',
              text: `Comment added to ${ticketKey}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to add comment to Jira ticket', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error adding comment to ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // jira_search_tickets - Search with JQL
  server.tool(
    'jira_search_tickets',
    'Search for Jira tickets using JQL (Jira Query Language). Examples: "project = PROJ AND status = Open", "assignee = currentUser()", "labels = bug AND priority = High"',
    {
      jql: z.string().describe('JQL query string'),
      maxResults: z.number().default(20).describe('Maximum results to return (default 20)'),
    },
    async ({ jql, maxResults }) => {
      logger.info('Searching Jira tickets', { jql, maxResults });

      try {
        const client = getJiraClient();
        const result = await client.searchTickets(jql, { maxResults });

        const ticketList = result.tickets
          .map((t) => `• **${t.key}**: ${t.summary} [${t.status}] ${t.assignee ? `(@${t.assignee})` : ''}`)
          .join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `**Found ${result.total} tickets** (showing ${result.tickets.length}):\n\n${ticketList || 'No tickets found.'}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to search Jira tickets', { jql, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error searching tickets: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // jira_attach_file - Attach file to ticket
  server.tool(
    'jira_attach_file',
    'Upload and attach a file (screenshot, log, etc.) to a Jira ticket',
    {
      ticketKey: z.string().describe('Jira ticket key'),
      filePath: z.string().describe('Absolute path to the file to attach'),
    },
    async ({ ticketKey, filePath }) => {
      logger.info('Attaching file to Jira ticket', { ticketKey, filePath });

      try {
        const client = getJiraClient();
        const result = await client.attachFile(ticketKey, filePath);

        return {
          content: [
            {
              type: 'text',
              text: `File attached to ${ticketKey}:\n- Filename: ${result.filename}\n- Size: ${result.size} bytes\n- ID: ${result.attachmentId}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to attach file to Jira ticket', { ticketKey, filePath, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error attaching file to ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // jira_get_transitions - Get available status transitions
  server.tool(
    'jira_get_transitions',
    'Get available status transitions for a Jira ticket. Use this to see what statuses a ticket can be moved to.',
    {
      ticketKey: z.string().describe('Jira ticket key'),
    },
    async ({ ticketKey }) => {
      logger.info('Getting available transitions', { ticketKey });

      try {
        const client = getJiraClient();
        const transitions = await client.getAvailableTransitions(ticketKey);

        const transitionList = transitions
          .map((t) => `• ${t.name}`)
          .join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `**Available transitions for ${ticketKey}:**\n\n${transitionList || 'No transitions available.'}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error('Failed to get transitions', { ticketKey, error: message });
        return {
          content: [
            {
              type: 'text',
              text: `Error getting transitions for ${ticketKey}: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  logger.info('Jira tools registered', { count: 6 });
}
