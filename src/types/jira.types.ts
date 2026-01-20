/**
 * Jira attachment/screenshot
 */
export interface JiraAttachment {
  id: string;
  filename: string;
  mimeType: string;
  url: string;
  size: number;
  created: string;
}

/**
 * Downloaded image content with base64 data
 */
export interface JiraImageContent {
  attachmentId: string;
  filename: string;
  mimeType: string;
  base64Data: string;
  size: number;
}

/**
 * Result wrapper for attachment download operations
 */
export interface AttachmentDownloadResult {
  success: boolean;
  attachment: JiraAttachment;
  imageContent?: JiraImageContent;
  error?: string;
  skipped?: boolean;
  skipReason?: string;
}

/**
 * Jira comment
 */
export interface JiraComment {
  id: string;
  author: string;
  body: string;
  created: string;
  updated: string;
}

/**
 * Jira ticket details
 */
export interface JiraTicket {
  key: string;
  summary: string;
  description: string | null;
  status: string;
  priority: string;
  assignee: string | null;
  reporter: string;
  labels: string[];
  components: string[];
  attachments: JiraAttachment[];
  comments: JiraComment[];
  acceptanceCriteria: string | null;
  storyPoints: number | null;
  epicLink: string | null;
  parentKey: string | null;
  subtasks: string[];
  linkedIssues: Array<{
    type: string;
    key: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Jira status transition
 */
export interface JiraTransition {
  id: string;
  name: string;
  to: {
    id: string;
    name: string;
  };
}

/**
 * Jira search result
 */
export interface JiraSearchResult {
  total: number;
  tickets: Array<{
    key: string;
    summary: string;
    status: string;
    priority: string;
  }>;
}

/**
 * Parameters for fetching a Jira ticket
 */
export interface FetchTicketParams {
  ticketKey: string;
  includeAttachments?: boolean;
  includeComments?: boolean;
}

/**
 * Parameters for updating Jira status
 */
export interface UpdateStatusParams {
  ticketKey: string;
  targetStatus: string;
  comment?: string;
}

/**
 * Parameters for adding a Jira comment
 */
export interface AddCommentParams {
  ticketKey: string;
  comment: string;
  visibility?: 'public' | 'internal';
}
