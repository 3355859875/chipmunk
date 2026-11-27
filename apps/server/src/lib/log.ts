export type LogFormat = "json" | "text" | "off";
type Level = "info" | "warn" | "error";

/**
 * One line per event. JSON for log collectors (the default when stdout is
 * not a terminal, e.g. in Docker), plain text for people, or nothing (tests).
 */
export class Logger {
  constructor(private format: LogFormat) {}

  write(level: Level, msg: string, fields: Record<string, unknown> = {}) {
    if (this.format === "off") return;
    const out = level === "info" ? console.log : console.error;
    if (this.format === "json") {
      out(JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields }));
    } else {
      const extra = Object.entries(fields).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join(" ");
      out(`${level === "info" ? "" : level.toUpperCase() + " "}${msg}${extra ? "  " + extra : ""}`);
    }
  }

  info(msg: string, fields?: Record<string, unknown>) { this.write("info", msg, fields); }
  warn(msg: string, fields?: Record<string, unknown>) { this.write("warn", msg, fields); }
  error(msg: string, fields?: Record<string, unknown>) { this.write("error", msg, fields); }
}
