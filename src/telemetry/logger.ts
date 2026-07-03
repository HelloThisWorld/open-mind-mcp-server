/**
 * Minimal structured JSON logger.
 *
 * All log lines go to stderr: stdout is reserved for the MCP stdio transport,
 * and any stray write there would corrupt the protocol stream.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function activeLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  return raw in LEVEL_ORDER ? (raw as LogLevel) : "info";
}

function write(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[activeLevel()]) {
    return;
  }
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...fields });
  process.stderr.write(`${line}\n`);
}

export const logger = {
  debug: (event: string, fields?: Record<string, unknown>): void => write("debug", event, fields),
  info: (event: string, fields?: Record<string, unknown>): void => write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>): void => write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>): void => write("error", event, fields),
};
