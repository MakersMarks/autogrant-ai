import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { decideOAuthConsent } from "@/lib/oauth-consent";
import { Button } from "@/components/ui/button";
import { Logo } from "./Logo";

export function AgentConsent({ authorizationId, clientName, clientUri, accountEmail }: {
  authorizationId: string;
  clientName: string;
  clientUri: string;
  accountEmail: string;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function decide(approve: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const target = await decideOAuthConsent(supabase.auth.oauth, authorizationId, approve);
      window.location.assign(target);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your decision. Try again.");
      pending.current = false;
      setBusy(false);
    }
  }
  return <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
    <div className="w-full max-w-lg space-y-6">
      <Logo />
      <h1 className="text-2xl font-semibold break-words">Connect {clientName || "your assistant"} to AutoGrant</h1>
      <p className="text-sm text-muted-foreground break-words">Signed in as {accountEmail}</p>
      {clientUri && <p className="text-sm text-muted-foreground break-all">Requesting app: {clientUri}</p>}
      <div className="space-y-3 border-y border-border py-5">
        <p>This assistant will be able to read:</p>
        <ul className="list-disc pl-5 space-y-2 text-sm">
          <li>Your saved business profile, including location, financial facts, and demographic answers.</li>
          <li>Your grant applications and their recorded statuses.</li>
          <li>Your Vault document names and categories, but not file contents or download links.</li>
        </ul>
        <p className="text-sm text-muted-foreground">It cannot change or delete documents, submit applications, or access another applicant’s information. Approve only an assistant you trust.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-3">
        <Button disabled={busy} onClick={() => void decide(true)}>{busy ? "Saving decision…" : "Approve connection"}</Button>
        <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>Deny</Button>
      </div>
    </div>
  </main>;
}