import pino from 'pino';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LoggerOptions {
  level?: LogLevel;
  pretty?: boolean;
  name?: string;
}

/**
 * Logger interface that wraps pino with correct typing
 */
export interface Logger {
  debug(msg: string, obj?: Record<string, unknown>): void;
  info(msg: string, obj?: Record<string, unknown>): void;
  warn(msg: string, obj?: Record<string, unknown>): void;
  error(msg: string, obj?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

/**
 * Wraps a pino logger with our interface
 */
function wrapPinoLogger(pinoLogger: pino.Logger): Logger {
  return {
    debug(msg: string, obj?: Record<string, unknown>): void {
      if (obj) {
        pinoLogger.debug(obj, msg);
      } else {
        pinoLogger.debug(msg);
      }
    },
    info(msg: string, obj?: Record<string, unknown>): void {
      if (obj) {
        pinoLogger.info(obj, msg);
      } else {
        pinoLogger.info(msg);
      }
    },
    warn(msg: string, obj?: Record<string, unknown>): void {
      if (obj) {
        pinoLogger.warn(obj, msg);
      } else {
        pinoLogger.warn(msg);
      }
    },
    error(msg: string, obj?: Record<string, unknown>): void {
      if (obj) {
        pinoLogger.error(obj, msg);
      } else {
        pinoLogger.error(msg);
      }
    },
    child(bindings: Record<string, unknown>): Logger {
      return wrapPinoLogger(pinoLogger.child(bindings));
    },
  };
}

/**
 * Creates a configured pino logger instance
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const {
    level = 'info',
    pretty = process.env.LOG_PRETTY === 'true',
    name = 'jira-to-pr-mcp',
  } = options;

  const transport = pretty
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined;

  const pinoLogger = pino({
    name,
    level,
    transport,
    base: {
      pid: undefined,
      hostname: undefined,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });

  return wrapPinoLogger(pinoLogger);
}

/**
 * Default logger instance
 */
export const logger = createLogger({
  level: (process.env.LOG_LEVEL as LogLevel) || 'info',
  pretty: process.env.LOG_PRETTY === 'true',
});

/**
 * Creates a child logger with additional context
 */
export function createChildLogger(
  parent: Logger,
  context: Record<string, unknown>
): Logger {
  return parent.child(context);
}

/**
 * Workflow-specific logger
 */
export function createWorkflowLogger(
  workflowId: string,
  ticketKey: string
): Logger {
  return createChildLogger(logger, { workflowId, ticketKey });
}
