import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callerId, supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_vault_documents",
  title: "List Vault document labels",
  description: "List up to 50 of the authorized applicant's Vault document names and categories, without file contents, download links, or storage paths.",
  inputSchema: { limit: z.number().int().min(1).max(50).default(20).describe("Maximum number of document labels to return, from 1 to 50.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit }, ctx) => {
    const { data, error } = await supabaseForUser(ctx).from("vault_documents")
      .select("id,file_name,category_tag,slot_key,mime_type,size_bytes,created_at")
      .eq("user_id", callerId(ctx)).order("created_at", { ascending: false }).limit(limit);
    if (error) throw new ToolError("Could not read your document list. Try again.");
    return { content: [{ type: "text", text: data?.length ? JSON.stringify(data) : "No saved Vault documents." }] };
  },
});