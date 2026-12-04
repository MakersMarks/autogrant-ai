import { trackLovableEvent } from "@/lib/lovable-error-reporting";

/**
 * Wraps one WebMCP tool call so the workspace can see how assistant-initiated
 * actions behave. Only the tool name, outcome and duration are recorded;
 * arguments and results can contain applicant data and are never sent.
 *
 * Failures are rethrown unchanged so the calling assistant receives the real
 * reason instead of a generic telemetry failure.
 */
export function runWebMCPTool<T>(tool: string, run: () => T): T {
  const startedAt = Date.now();
  try {
    const value = run();
    trackLovableEvent("webmcp_tool_completed", {
      tool,
      outcome: "completed",
      durationMs: Date.now() - startedAt,
    });
    return value;
  } catch (error) {
    trackLovableEvent("webmcp_tool_completed", {
      tool,
      outcome: "failed",
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}
