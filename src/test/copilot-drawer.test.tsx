import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  copilotChat: vi.fn(),
  executeCopilotAction: vi.fn(),
  reportCopilotDiagnostic: vi.fn(),
}));

import { CopilotDrawer } from "@/components/autogrant/CopilotDrawer";
import { copilotChat, executeCopilotAction, reportCopilotDiagnostic } from "@/lib/ai/ai.functions";

describe("Copilot drawer access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(reportCopilotDiagnostic).mockResolvedValue({ recorded: true });
  });

  afterEach(() => {
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it("prompts visitors to sign in before chatting or uploading", () => {
    const onSignIn = vi.fn();
    render(
      <CopilotDrawer
        isAuthenticated={false}
        onSignIn={onSignIn}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in to chat or upload" }));

    expect(onSignIn).toHaveBeenCalledOnce();
    expect(screen.getByText(/Sign in to chat with Stark/)).toBeInTheDocument();
  });

  it("keeps stored chat messages when the saved session resolves after first render", () => {
    window.localStorage.setItem(
      "autogrant.copilot.messages.v1",
      JSON.stringify([
        { role: "user", content: "I have a driver's license and an EIN." },
        { role: "assistant", content: "Got it. You have an EIN." },
      ]),
    );
    const props = {
      onSignIn: vi.fn(),
      onUploadFile: vi.fn(),
      onActionComplete: vi.fn(),
    };
    const view = render(<CopilotDrawer isAuthenticated={false} {...props} />);
    view.rerender(<CopilotDrawer isAuthenticated {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    expect(screen.getByText(/I have a driver's license and an EIN/)).toBeInTheDocument();
    expect(screen.getByText(/You have an EIN/)).toBeInTheDocument();
    expect(window.localStorage.getItem("autogrant.copilot.messages.v1")).toContain("EIN");
  });

  it("adds a chosen priced equipment line to the budget worksheet after confirmation", async () => {
    const action = {
      type: "add_budget_equipment_item" as const,
      vendor: "bestbuy.com",
      itemName: "HP 15.6 Laptop",
      quantity: 1,
      unitCost: 549.99,
      priceLink: "https://www.bestbuy.com/site/laptop/6446604.p",
      priceSource:
        'bestbuy.com, "HP 15.6 Laptop", https://www.bestbuy.com/site/laptop/6446604.p, Read Dec 15, 2026',
    };
    vi.mocked(copilotChat).mockResolvedValue({ reply: "Option 1 is $549.99 at Best Buy.", action });
    const onActionComplete = vi.fn();
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={onActionComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Use option 1." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const confirm = await screen.findByRole("button", { name: /Confirm & Add equipment line/ });
    expect(screen.getByText("HP 15.6 Laptop")).toBeInTheDocument();
    fireEvent.click(confirm);

    await vi.waitFor(() => expect(onActionComplete).toHaveBeenCalledWith(action));
    expect(executeCopilotAction).not.toHaveBeenCalled();
    expect(screen.getByText(/Added HP 15\.6 Laptop to your budget worksheet/)).toBeInTheDocument();
  });

  it("shows the guideline analysis action with the funder URL before confirmation", async () => {
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I found the official guidelines. Confirm and I will read and save them.",
      action: {
        type: "analyze_guidelines",
        grantId: "verizon-digital-ready-grant",
        grantTitle: "Verizon Small Business Digital Ready Grant",
        guidelinesUrl: "https://digitalready.verizonwireless.com/funding/details",
      },
    });
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Read the Verizon guidelines and save the checklist." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(
        screen.getByText(/Read guidelines and save the verified checklist/i),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/digitalready\.verizonwireless\.com\/funding\/details/i),
    ).toBeInTheDocument();
  });

  it("sends the selected grant context with Copilot messages", async () => {
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I can help with this grant.",
      action: { type: "none" },
    });
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
        activeGrant={{
          id: "ia-grant-1",
          title: "Community Grant",
          funder: "Iowa Agency",
          amount: "$10,000",
          deadline: "Jan 29, 2027",
          fit: "Good fit",
          tier: "State",
          categoryCode: "CD",
          eligibilityReason: "Iowa applicants",
          portalUrl: "https://example.gov/apply",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "What do I need to apply?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() => expect(copilotChat).toHaveBeenCalledOnce());
    expect(vi.mocked(copilotChat).mock.calls[0]?.[0]).toMatchObject({
      data: {
        activeGrant: {
          id: "ia-grant-1",
          title: "Community Grant",
          portalUrl: "https://example.gov/apply",
        },
      },
    });
  });

  it("shows a structured location change and runs it only after confirmation", async () => {
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I can save Davenport, Scott County, Iowa.",
      action: {
        type: "update_location",
        city: "Davenport",
        county: "Scott County",
        stateCode: "IA",
      },
    });
    vi.mocked(executeCopilotAction).mockResolvedValue({
      message: "Saved your location as Davenport, Scott County, Iowa.",
    });
    const onActionComplete = vi.fn();
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={onActionComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Move my saved location to Davenport, Iowa." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(screen.getByText("Davenport, Scott County, IA")).toBeInTheDocument(),
    );
    expect(executeCopilotAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Save location/ }));

    await vi.waitFor(() => expect(onActionComplete).toHaveBeenCalledOnce());
    expect(vi.mocked(executeCopilotAction).mock.calls[0]?.[0]).toMatchObject({
      data: {
        type: "update_location",
        city: "Davenport",
        county: "Scott County",
        stateCode: "IA",
      },
    });
  });

  it("proposes a tracker draft without saving it until confirmed", async () => {
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I can add this grant to your tracker as a draft.",
      action: {
        type: "save_application",
        grantId: "ia-grant-1",
        title: "Community Grant",
        funder: "Iowa Agency",
        amount: "$10,000",
      },
    });
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Track the Community Grant for me." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(screen.getByText("Community Grant · Iowa Agency")).toBeInTheDocument(),
    );
    expect(screen.getByText("$10,000")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Confirm & Save grant to tracker/ }),
    ).toBeInTheDocument();
    expect(executeCopilotAction).not.toHaveBeenCalled();
  });

  it("runs a tracker removal from the explicit confirmation button without a native dialog", async () => {
    const applicationId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I can remove that application from your tracker.",
      action: {
        type: "remove_application",
        applicationId,
        applicationTitle: "Tracker Removal Test Grant",
      },
    });
    vi.mocked(executeCopilotAction).mockResolvedValue({
      message: "Removed the application from your tracker.",
    });
    const confirm = vi.spyOn(window, "confirm");
    const onActionComplete = vi.fn();
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={onActionComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Remove that application from my tracker." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(screen.getByText(/Tracker Removal Test Grant/)).toBeInTheDocument(),
    );
    expect(executeCopilotAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Remove application/ }));

    await vi.waitFor(() => expect(executeCopilotAction).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(onActionComplete).toHaveBeenCalledOnce());
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("runs a Vault deletion from the explicit confirmation card without a native dialog", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    vi.mocked(copilotChat).mockResolvedValue({
      reply: "I can delete that Vault file.",
      action: { type: "delete_vault_file", documentId, documentName: "old-letter.pdf" },
    });
    vi.mocked(executeCopilotAction).mockResolvedValue({
      message: "Deleted the Vault file.",
    });
    const confirm = vi.spyOn(window, "confirm");
    const onActionComplete = vi.fn();
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={onActionComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Delete the file I uploaded yesterday." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Confirm & Delete Vault file/ }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("old-letter.pdf")).toBeInTheDocument();
    expect(executeCopilotAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Delete Vault file/ }));

    await vi.waitFor(() => expect(executeCopilotAction).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(onActionComplete).toHaveBeenCalledWith({
        type: "delete_vault_file",
        documentId,
        documentName: "old-letter.pdf",
      }),
    );
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("retries once when the first reply is empty and keeps the answer", async () => {
    vi.mocked(copilotChat)
      .mockResolvedValueOnce(undefined as never)
      .mockResolvedValueOnce({ reply: "Here is your shortlist.", action: { type: "none" } });
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Find grants I actually qualify for" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() => expect(screen.getByText("Here is your shortlist.")).toBeInTheDocument());
    expect(copilotChat).toHaveBeenCalledTimes(2);
    expect(reportCopilotDiagnostic).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("dictates spoken words into the composer", async () => {
    class FakeRecognition {
      static last: FakeRecognition | null = null;
      continuous = false;
      interimResults = false;
      lang = "";
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn();
      stop = vi.fn();
      abort = vi.fn();
      constructor() {
        FakeRecognition.last = this;
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: FakeRecognition,
      configurable: true,
    });
    vi.mocked(copilotChat).mockResolvedValue({ reply: "Got it.", action: { type: "none" } });
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const mic = screen.getByRole("button", { name: "Speak to Stark" });
    fireEvent.click(mic);

    const recognition = FakeRecognition.last;
    expect(recognition).not.toBeNull();
    expect(recognition?.start).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Stop dictation" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await act(async () => {
      recognition?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: false, 0: { transcript: "find grants in Iowa" } },
        },
      });
    });
    expect(screen.getByLabelText("Message Stark")).toHaveValue("find grants in Iowa");

    fireEvent.click(screen.getByRole("button", { name: "Stop dictation" }));
    expect(recognition?.stop).toHaveBeenCalledOnce();
  });

  it("explains a missing reply instead of exposing a TypeError and restores the message", async () => {
    vi.mocked(copilotChat).mockResolvedValue(undefined as never);
    render(
      <CopilotDrawer
        isAuthenticated
        onSignIn={vi.fn()}
        onUploadFile={vi.fn()}
        onActionComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Find grants I actually qualify for" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/didn't come through/i),
    );
    expect(copilotChat).toHaveBeenCalledTimes(2);
    expect(reportCopilotDiagnostic).toHaveBeenCalledTimes(2);
    expect(vi.mocked(reportCopilotDiagnostic).mock.calls[0]?.[0]).toMatchObject({
      data: { stage: "first", valueKind: "undefined" },
    });
    expect(screen.getByLabelText("Message Stark")).toHaveValue(
      "Find grants I actually qualify for",
    );
    // The failed bubble was taken out of the thread, so no user bubble remains.
    const userBubbles = () =>
      screen
        .queryAllByRole("article")
        .filter((item) => item.textContent?.includes("Find grants I actually qualify for"));
    expect(userBubbles()).toHaveLength(0);

    vi.mocked(copilotChat).mockResolvedValue({
      reply: "Here is your shortlist.",
      action: { type: "none" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(screen.getByText("Here is your shortlist.")).toBeInTheDocument());
    expect(userBubbles()).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
