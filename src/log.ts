/**
 * Minimal structured logger for homeplane-matter. matter.js has its own logger
 * (configurable via MATTER_LOG_LEVEL); this one is for the k8s/bridge glue.
 */

type Level = "debug" | "info" | "warn" | "error";

const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = order[(process.env.LOG_LEVEL as Level) ?? "info"] ?? order.info;

function emit(level: Level, msg: string, fields?: Record<string, unknown>) {
  if (order[level] < threshold) return;
  const extra = fields ? " " + JSON.stringify(fields) : "";
  const line = `[${level.toUpperCase()}] ${msg}${extra}`;
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (msg: string, fields?: Record<string, unknown>) => emit("debug", msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => emit("info", msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => emit("warn", msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => emit("error", msg, fields),
};
