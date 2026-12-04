import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

const { agentConnectionStatus, listGrants, revokeGrant } = vi.hoisted(() => ({
  agentConnectionStatus: vi.fn(),
  listGrants: vi.fn(),
  revokeGrant: vi.fn(),
}));

vi.mock("@/lib/mcp/access-status.functions", () => ({ agentConnectionStatus }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { oauth: { listGrants, revokeGrant } } },
}));

import { AgentConnections } from "@/components/autogrant/AgentConnections";

const grant = {
  client: { id: "client-1", name: "Trusty Assistant", uri: "https://assistant.example" },
  scopes: ["openid"],
  granted_at: "2026-12-04T12:00:00.000Z",
};

describe("Agent connections settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    agentConnectionStatus.mockResolvedValue({
      available: true,
      detail: "Agent connections are ready to authorize.",
    });
    listGrants.mockResolvedValue({ data: [grant], error: null });
    revokeGrant.mockResolvedValue({ data: {}, error: null });
  });

  it("lists a connected assistant and revokes it on request", async () => {
    render(<AgentConnections signedIn />);

    expect(await screen.findByText("Trusty Assistant")).toBeInTheDocument();
    expect(screen.getByText(/assistant\.example/)).toBeInTheDocument();
    expect(agentConnectionStatus).toHaveBeenCalledOnce();
    expect(listGrants).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Revoke access" }));

    await vi.waitFor(() => expect(revokeGrant).toHaveBeenCalledWith({ clientId: "client-1" }));
    await vi.waitFor(() =>
      expect(screen.getByText(/No assistant is connected/)).toBeInTheDocument(),
    );
  });

  it("explains when the project's OAuth server is switched off instead of offering connections", async () => {
    agentConnectionStatus.mockResolvedValue({
      available: false,
      detail: "Agent connections are not switched on yet: the project's OAuth server is disabled.",
    });
    render(<AgentConnections signedIn />);

    expect(await screen.findByText(/OAuth server is disabled/)).toBeInTheDocument();
    expect(listGrants).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Revoke access" })).not.toBeInTheDocument();
  });

  it("asks a signed-out visitor to sign in and shows the server address", async () => {
    render(<AgentConnections signedIn={false} />);

    expect(screen.getByText("Sign in to manage agent connections.")).toBeInTheDocument();
    expect(screen.getByText(/\/mcp$/)).toBeInTheDocument();
    expect(agentConnectionStatus).not.toHaveBeenCalled();
  });
});
