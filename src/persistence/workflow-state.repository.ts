import pg from 'pg';
import { logger } from '../utils/logger.js';
import { DatabaseError } from '../errors/index.js';
import type { DatabaseConfig } from '../types/config.types.js';
import type {
  WorkflowState,
  WorkflowStatus,
  WorkflowSummary,
} from '../types/workflow.types.js';

const { Pool } = pg;

/**
 * PostgreSQL repository for workflow state persistence
 */
export class WorkflowStateRepository {
  private pool: pg.Pool;
  private initialized: boolean = false;

  constructor(config: DatabaseConfig) {
    this.pool = new Pool({
      connectionString: config.connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }

  /**
   * Initializes the database schema
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      logger.info('Initializing database schema...');

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS workflows (
          workflow_id UUID PRIMARY KEY,
          ticket_key VARCHAR(50) NOT NULL,
          repository_path TEXT NOT NULL,
          worktree_path TEXT,
          branch_name VARCHAR(255),
          current_stage VARCHAR(50) NOT NULL,
          status VARCHAR(20) NOT NULL,
          stage_history JSONB NOT NULL DEFAULT '[]',
          context JSONB NOT NULL DEFAULT '{}',
          options JSONB NOT NULL DEFAULT '{}',
          pause_reason TEXT,
          error_message TEXT,
          pending_approval JSONB,
          escalations JSONB NOT NULL DEFAULT '[]',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_workflows_ticket_key ON workflows(ticket_key);
        CREATE INDEX IF NOT EXISTS idx_workflows_status ON workflows(status);
        CREATE INDEX IF NOT EXISTS idx_workflows_created_at ON workflows(created_at DESC);
      `);

      // Create audit log table
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS workflow_audit_log (
          id SERIAL PRIMARY KEY,
          workflow_id UUID NOT NULL REFERENCES workflows(workflow_id),
          action VARCHAR(50) NOT NULL,
          stage VARCHAR(50),
          details JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_audit_workflow_id ON workflow_audit_log(workflow_id);
      `);

      this.initialized = true;
      logger.info('Database schema initialized');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to initialize database schema', { error: message });
      throw new DatabaseError(`Failed to initialize schema: ${message}`);
    }
  }

  /**
   * Saves a workflow state
   */
  async save(workflow: WorkflowState): Promise<void> {
    try {
      await this.pool.query(
        `
        INSERT INTO workflows (
          workflow_id, ticket_key, repository_path, worktree_path, branch_name,
          current_stage, status, stage_history, context, options,
          pause_reason, error_message, pending_approval, escalations, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        ON CONFLICT (workflow_id) DO UPDATE SET
          worktree_path = EXCLUDED.worktree_path,
          branch_name = EXCLUDED.branch_name,
          current_stage = EXCLUDED.current_stage,
          status = EXCLUDED.status,
          stage_history = EXCLUDED.stage_history,
          context = EXCLUDED.context,
          options = EXCLUDED.options,
          pause_reason = EXCLUDED.pause_reason,
          error_message = EXCLUDED.error_message,
          pending_approval = EXCLUDED.pending_approval,
          escalations = EXCLUDED.escalations,
          updated_at = EXCLUDED.updated_at
        `,
        [
          workflow.workflowId,
          workflow.ticketKey,
          workflow.repositoryPath,
          workflow.worktreePath,
          workflow.branchName,
          workflow.currentStage,
          workflow.status,
          JSON.stringify(workflow.stageHistory),
          JSON.stringify(workflow.context),
          JSON.stringify(workflow.options),
          workflow.pauseReason,
          workflow.errorMessage,
          workflow.pendingApproval ? JSON.stringify(workflow.pendingApproval) : null,
          JSON.stringify(workflow.escalations || []),
          workflow.createdAt,
          workflow.updatedAt,
        ]
      );

      logger.debug('Saved workflow state', {
        workflowId: workflow.workflowId,
        status: workflow.status,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to save workflow state', {
        workflowId: workflow.workflowId,
        error: message,
      });
      throw new DatabaseError(`Failed to save workflow: ${message}`);
    }
  }

  /**
   * Finds a workflow by ID
   */
  async findById(workflowId: string): Promise<WorkflowState | null> {
    try {
      const result = await this.pool.query(
        'SELECT * FROM workflows WHERE workflow_id = $1',
        [workflowId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return this.rowToWorkflowState(result.rows[0]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to find workflow', { workflowId, error: message });
      throw new DatabaseError(`Failed to find workflow: ${message}`);
    }
  }

  /**
   * Finds all workflows with optional filtering
   */
  async findAll(filters: {
    status?: WorkflowStatus;
    ticketKey?: string;
    limit?: number;
  }): Promise<WorkflowSummary[]> {
    try {
      let query = 'SELECT workflow_id, ticket_key, status, current_stage, created_at, updated_at FROM workflows WHERE 1=1';
      const params: (string | number)[] = [];
      let paramIndex = 1;

      if (filters.status) {
        query += ` AND status = $${paramIndex++}`;
        params.push(filters.status);
      }

      if (filters.ticketKey) {
        query += ` AND ticket_key = $${paramIndex++}`;
        params.push(filters.ticketKey);
      }

      query += ' ORDER BY created_at DESC';

      if (filters.limit) {
        query += ` LIMIT $${paramIndex++}`;
        params.push(filters.limit);
      }

      const result = await this.pool.query(query, params);

      return result.rows.map((row) => ({
        workflowId: row.workflow_id,
        ticketKey: row.ticket_key,
        status: row.status as WorkflowStatus,
        currentStage: row.current_stage,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error('Failed to list workflows', { filters, error: message });
      throw new DatabaseError(`Failed to list workflows: ${message}`);
    }
  }

  /**
   * Logs an audit entry
   */
  async logAudit(
    workflowId: string,
    action: string,
    stage: string | null,
    details: Record<string, unknown> = {}
  ): Promise<void> {
    try {
      await this.pool.query(
        'INSERT INTO workflow_audit_log (workflow_id, action, stage, details) VALUES ($1, $2, $3, $4)',
        [workflowId, action, stage, JSON.stringify(details)]
      );
    } catch (error) {
      // Don't throw on audit failures, just log
      logger.warn('Failed to log audit entry', {
        workflowId,
        action,
        error: error instanceof Error ? error.message : 'Unknown',
      });
    }
  }

  /**
   * Converts a database row to WorkflowState
   */
  private rowToWorkflowState(row: Record<string, unknown>): WorkflowState {
    return {
      workflowId: row.workflow_id as string,
      ticketKey: row.ticket_key as string,
      repositoryPath: row.repository_path as string,
      worktreePath: row.worktree_path as string | null,
      branchName: row.branch_name as string | null,
      currentStage: row.current_stage as WorkflowState['currentStage'],
      status: row.status as WorkflowStatus,
      stageHistory: row.stage_history as WorkflowState['stageHistory'],
      context: row.context as WorkflowState['context'],
      options: row.options as WorkflowState['options'],
      pauseReason: row.pause_reason as string | null,
      errorMessage: row.error_message as string | null,
      pendingApproval: row.pending_approval as WorkflowState['pendingApproval'],
      escalations: (row.escalations as WorkflowState['escalations']) || [],
      createdAt: (row.created_at as Date).toISOString(),
      updatedAt: (row.updated_at as Date).toISOString(),
    };
  }

  /**
   * Closes the database connection pool
   */
  async close(): Promise<void> {
    await this.pool.end();
    this.initialized = false;
    logger.info('Database connection pool closed');
  }
}
