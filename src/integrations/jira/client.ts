import { Version3Client } from 'jira.js';
import { logger } from '../../utils/logger.js';
import { adfToPlainText } from '../../utils/adf-parser.js';
import { JiraError } from '../../errors/index.js';
import {
  isSupportedImageType,
  IMAGE_DOWNLOAD_DEFAULTS,
} from '../../utils/image-utils.js';
import type { JiraConfig } from '../../types/config.types.js';
import type {
  JiraTicket,
  JiraAttachment,
  JiraComment,
  JiraImageContent,
  AttachmentDownloadResult,
} from '../../types/jira.types.js';

/**
 * Jira API client wrapper
 */
export class JiraClient {
  private client: Version3Client;
  private config: JiraConfig;

  constructor(config: JiraConfig) {
    this.config = config;
    this.client = new Version3Client({
      host: config.baseUrl,
      authentication: {
        basic: {
          email: config.email,
          apiToken: config.apiToken,
        },
      },
    });
  }

  /**
   * Fetches a Jira ticket with all details
   */
  async getTicket(
    ticketKey: string,
    options: { includeAttachments?: boolean; includeComments?: boolean } = {}
  ): Promise<JiraTicket> {
    const { includeAttachments = true, includeComments = true } = options;

    try {
      logger.debug('Fetching Jira ticket', { ticketKey });

      const issue = await this.client.issues.getIssue({
        issueIdOrKey: ticketKey,
        expand: includeComments ? 'renderedFields,changelog' : 'renderedFields',
      });

      const fields = issue.fields as Record<string, unknown>;

      // Extract attachments
      const attachments: JiraAttachment[] = includeAttachments
        ? ((fields.attachment as Array<Record<string, unknown>>) || []).map((a) => ({
            id: String(a.id),
            filename: String(a.filename),
            mimeType: String(a.mimeType),
            url: String(a.content),
            size: Number(a.size),
            created: String(a.created),
          }))
        : [];

      // Extract comments
      const comments: JiraComment[] = includeComments
        ? ((fields.comment as { comments?: Array<Record<string, unknown>> })?.comments || []).map((c) => ({
            id: String(c.id),
            author: String((c.author as Record<string, unknown>)?.displayName || 'Unknown'),
            body: adfToPlainText(c.body),
            created: String(c.created),
            updated: String(c.updated),
          }))
        : [];

      // Extract acceptance criteria (common custom field)
      const acceptanceCriteria = this.extractCustomField(fields, 'Acceptance Criteria');

      // Extract story points
      const storyPoints = this.extractCustomField(fields, 'Story Points');

      const ticket: JiraTicket = {
        key: issue.key,
        summary: String(fields.summary || ''),
        description: fields.description ? adfToPlainText(fields.description) : null,
        status: String((fields.status as Record<string, unknown>)?.name || 'Unknown'),
        priority: String((fields.priority as Record<string, unknown>)?.name || 'Medium'),
        assignee: (fields.assignee as Record<string, unknown>)?.displayName
          ? String((fields.assignee as Record<string, unknown>).displayName)
          : null,
        reporter: String((fields.reporter as Record<string, unknown>)?.displayName || 'Unknown'),
        labels: (fields.labels as string[]) || [],
        components: ((fields.components as Array<Record<string, unknown>>) || []).map((c) =>
          String(c.name)
        ),
        attachments,
        comments,
        acceptanceCriteria: acceptanceCriteria ? adfToPlainText(acceptanceCriteria) : null,
        storyPoints: storyPoints ? Number(storyPoints) : null,
        epicLink: fields.epicLink ? String(fields.epicLink) : null,
        parentKey: (fields.parent as Record<string, unknown>)?.key
          ? String((fields.parent as Record<string, unknown>).key)
          : null,
        subtasks: ((fields.subtasks as Array<Record<string, unknown>>) || []).map((s) =>
          String(s.key)
        ),
        linkedIssues: ((fields.issuelinks as Array<Record<string, unknown>>) || []).map((link) => ({
          type: String((link.type as Record<string, unknown>)?.name || 'Related'),
          key: String(
            (link.inwardIssue as Record<string, unknown>)?.key ||
              (link.outwardIssue as Record<string, unknown>)?.key ||
              ''
          ),
        })),
        createdAt: String(fields.created),
        updatedAt: String(fields.updated),
      };

      logger.debug('Fetched Jira ticket', { ticketKey, status: ticket.status });
      return ticket;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to fetch Jira ticket', { ticketKey, error: message });
      throw new JiraError(`Failed to fetch ticket ${ticketKey}: ${message}`, 500, ticketKey);
    }
  }

  /**
   * Transitions a ticket to a new status
   */
  async transitionTicket(
    ticketKey: string,
    targetStatus: string,
    comment?: string
  ): Promise<{ previousStatus: string; newStatus: string }> {
    try {
      logger.debug('Transitioning Jira ticket', { ticketKey, targetStatus });

      // Get current status
      const issue = await this.client.issues.getIssue({
        issueIdOrKey: ticketKey,
      });
      const previousStatus = String(
        (issue.fields as Record<string, unknown>).status
          ? ((issue.fields as Record<string, unknown>).status as Record<string, unknown>).name
          : 'Unknown'
      );

      // Get available transitions
      const transitions = await this.client.issues.getTransitions({
        issueIdOrKey: ticketKey,
      });

      const transition = transitions.transitions?.find(
        (t) => t.name?.toLowerCase() === targetStatus.toLowerCase()
      );

      if (!transition) {
        const available =
          transitions.transitions?.map((t) => t.name).join(', ') || 'none';
        throw new JiraError(
          `Transition to "${targetStatus}" not available. Available: ${available}`,
          400,
          ticketKey
        );
      }

      // Perform transition
      await this.client.issues.doTransition({
        issueIdOrKey: ticketKey,
        transition: { id: transition.id },
      });

      // Add comment if provided
      if (comment) {
        await this.addComment(ticketKey, comment);
      }

      logger.info('Transitioned Jira ticket', {
        ticketKey,
        previousStatus,
        newStatus: targetStatus,
      });

      return { previousStatus, newStatus: targetStatus };
    } catch (error) {
      if (error instanceof JiraError) throw error;
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to transition Jira ticket', { ticketKey, targetStatus, error: message });
      throw new JiraError(
        `Failed to transition ticket ${ticketKey}: ${message}`,
        500,
        ticketKey
      );
    }
  }

  /**
   * Adds a comment to a ticket
   */
  async addComment(
    ticketKey: string,
    comment: string
  ): Promise<{ commentId: string; createdAt: string }> {
    try {
      logger.debug('Adding comment to Jira ticket', { ticketKey });

      const result = await this.client.issueComments.addComment({
        issueIdOrKey: ticketKey,
        comment: comment,
      });

      const commentResult = result as unknown as { id?: string; created?: string };
      logger.debug('Added comment to Jira ticket', { ticketKey, commentId: commentResult.id });

      return {
        commentId: String(commentResult.id || 'unknown'),
        createdAt: String(commentResult.created || new Date().toISOString()),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to add comment to Jira ticket', { ticketKey, error: message });
      throw new JiraError(
        `Failed to add comment to ticket ${ticketKey}: ${message}`,
        500,
        ticketKey
      );
    }
  }

  /**
   * Searches for tickets using JQL
   */
  async searchTickets(
    jql: string,
    options: { maxResults?: number; fields?: string[] } = {}
  ): Promise<{ total: number; tickets: Array<{ key: string; summary: string; status: string; priority: string; assignee: string | null }> }> {
    const { maxResults = 50, fields = ['summary', 'status', 'priority', 'assignee'] } = options;

    try {
      logger.debug('Searching Jira tickets', { jql, maxResults });

      const result = await this.client.issueSearch.searchForIssuesUsingJql({
        jql,
        maxResults,
        fields,
      });

      const tickets = (result.issues || []).map((issue) => {
        const issueFields = issue.fields as Record<string, unknown>;
        return {
          key: issue.key,
          summary: String(issueFields.summary || ''),
          status: String((issueFields.status as Record<string, unknown>)?.name || 'Unknown'),
          priority: String((issueFields.priority as Record<string, unknown>)?.name || 'Medium'),
          assignee: (issueFields.assignee as Record<string, unknown>)?.displayName
            ? String((issueFields.assignee as Record<string, unknown>).displayName)
            : null,
        };
      });

      logger.info('Jira search completed', { jql, total: result.total, returned: tickets.length });

      return {
        total: result.total || 0,
        tickets,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to search Jira tickets', { jql, error: message });
      throw new JiraError(`Failed to search tickets: ${message}`, 500, null);
    }
  }

  /**
   * Attaches a file to a ticket
   */
  async attachFile(
    ticketKey: string,
    filePath: string,
    _description?: string
  ): Promise<{ attachmentId: string; filename: string; size: number }> {
    try {
      logger.debug('Attaching file to Jira ticket', { ticketKey, filePath });

      const fs = await import('fs');
      const path = await import('path');

      // Read the file
      const fileBuffer = fs.readFileSync(filePath);
      const filename = path.basename(filePath);

      // Create form data for upload
      const result = await this.client.issueAttachments.addAttachment({
        issueIdOrKey: ticketKey,
        attachment: {
          filename,
          file: fileBuffer,
        },
      });

      const attachment = Array.isArray(result) ? result[0] : result;
      const attachmentData = attachment as unknown as { id?: string; filename?: string; size?: number };

      logger.info('Attached file to Jira ticket', { ticketKey, filename });

      return {
        attachmentId: String(attachmentData.id || 'unknown'),
        filename: String(attachmentData.filename || filename),
        size: Number(attachmentData.size || fileBuffer.length),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to attach file to Jira ticket', { ticketKey, filePath, error: message });
      throw new JiraError(
        `Failed to attach file to ticket ${ticketKey}: ${message}`,
        500,
        ticketKey
      );
    }
  }

  /**
   * Gets available transitions for a ticket
   */
  async getAvailableTransitions(ticketKey: string): Promise<Array<{ id: string; name: string }>> {
    try {
      const transitions = await this.client.issues.getTransitions({
        issueIdOrKey: ticketKey,
      });

      return (transitions.transitions || []).map((t) => ({
        id: String(t.id),
        name: String(t.name),
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to get transitions', { ticketKey, error: message });
      throw new JiraError(`Failed to get transitions for ${ticketKey}: ${message}`, 500, ticketKey);
    }
  }

  /**
   * Downloads a single image attachment and returns base64 data
   */
  async downloadAttachment(
    attachment: JiraAttachment,
    maxSizeMB: number = IMAGE_DOWNLOAD_DEFAULTS.maxSizeMB
  ): Promise<AttachmentDownloadResult> {
    // Skip non-image types
    if (!isSupportedImageType(attachment.mimeType)) {
      return {
        success: false,
        attachment,
        skipped: true,
        skipReason: `Not a supported image type: ${attachment.mimeType}`,
      };
    }

    // Check size limit
    const maxSizeBytes = maxSizeMB * 1024 * 1024;
    if (attachment.size > maxSizeBytes) {
      logger.warn('Skipping large image attachment', {
        filename: attachment.filename,
        size: attachment.size,
        maxSize: maxSizeBytes,
      });
      return {
        success: false,
        attachment,
        skipped: true,
        skipReason: `Image too large: ${(attachment.size / (1024 * 1024)).toFixed(2)}MB exceeds ${maxSizeMB}MB limit`,
      };
    }

    try {
      logger.debug('Downloading attachment', {
        filename: attachment.filename,
        size: attachment.size,
      });

      // Create Basic auth header
      const authString = Buffer.from(
        `${this.config.email}:${this.config.apiToken}`
      ).toString('base64');

      // Fetch the attachment content
      const response = await fetch(attachment.url, {
        headers: {
          Authorization: `Basic ${authString}`,
          Accept: attachment.mimeType,
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      // Convert to base64
      const arrayBuffer = await response.arrayBuffer();
      const base64Data = Buffer.from(arrayBuffer).toString('base64');

      const imageContent: JiraImageContent = {
        attachmentId: attachment.id,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        base64Data,
        size: attachment.size,
      };

      logger.debug('Downloaded attachment', {
        filename: attachment.filename,
        base64Length: base64Data.length,
      });

      return {
        success: true,
        attachment,
        imageContent,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to download attachment', {
        filename: attachment.filename,
        error: message,
      });
      return {
        success: false,
        attachment,
        error: `Failed to download: ${message}`,
      };
    }
  }

  /**
   * Downloads multiple image attachments with limits
   */
  async downloadImageAttachments(
    attachments: JiraAttachment[],
    options: {
      maxSizeMB?: number;
      maxImages?: number;
    } = {}
  ): Promise<AttachmentDownloadResult[]> {
    const {
      maxSizeMB = IMAGE_DOWNLOAD_DEFAULTS.maxSizeMB,
      maxImages = IMAGE_DOWNLOAD_DEFAULTS.maxImagesPerTicket,
    } = options;

    // Filter to only image attachments first
    const imageAttachments = attachments.filter((a) =>
      isSupportedImageType(a.mimeType)
    );

    // Limit the number of images to download
    const attachmentsToDownload = imageAttachments.slice(0, maxImages);

    if (imageAttachments.length > maxImages) {
      logger.warn('Too many image attachments, limiting', {
        total: imageAttachments.length,
        limit: maxImages,
      });
    }

    logger.info('Downloading image attachments', {
      total: attachmentsToDownload.length,
      maxSizeMB,
    });

    // Download all images in parallel
    const results = await Promise.all(
      attachmentsToDownload.map((attachment) =>
        this.downloadAttachment(attachment, maxSizeMB)
      )
    );

    const successful = results.filter((r) => r.success).length;
    const skipped = results.filter((r) => r.skipped).length;
    const failed = results.filter((r) => !r.success && !r.skipped).length;

    logger.info('Image attachment download complete', {
      successful,
      skipped,
      failed,
    });

    return results;
  }

  /**
   * Extracts a custom field value by name
   */
  private extractCustomField(
    fields: Record<string, unknown>,
    fieldName: string
  ): unknown | null {
    // Try to find the field by name in custom fields
    for (const [key, value] of Object.entries(fields)) {
      if (key.startsWith('customfield_') && value) {
        // Check if this is the field we're looking for
        // This is a simplified approach - in production, you'd map field IDs
        if (typeof value === 'object' && value !== null && 'name' in value) {
          if ((value as { name: string }).name === fieldName) {
            return value;
          }
        }
      }
    }
    return null;
  }
}
