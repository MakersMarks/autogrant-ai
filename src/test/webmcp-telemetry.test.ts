import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/lovable-error-reporting", () => ({ trackLovableEvent: vi.fn() }));

import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";

describe("WebMCP tool telemetry", () => {
  it("returns the tool result and records a completed run", () => {
    const value = runWebMCPTool("read_workspace_view", () => "Current page: Overview.");

    expect(value).toBe("Current page: Overview.");
    expect(trackLovableEvent).toHaveBeenCalledWith(
      "webmcp_tool_completed",
      expect.objectContaining({ tool: "read_workspace_view", outcome: "completed" }),
    );
  });

  it("rethrows the original failure and records it", () => {
    const failure = new Error("Sign in before reading the workspace.");

    expect(() =>
      runWebMCPTool("read_workspace_view", () => {
        throw failure;
      }),
    ).toThrow(failure);
    expect(trackLovableEvent).toHaveBeenCalledWith(
      "webmcp_tool_completed",
      expect.objectContaining({ tool: "read_workspace_view", outcome: "failed" }),
    );
  });
});
