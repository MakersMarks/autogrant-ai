import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callerId, supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_applications",
  title: "List grant applications",
  description: "List up to 50 of the authorized applicant's most recent saved grant applications and statuses; does not submit or change applications.",
  inputSchema: { limit: z.number().int().min(1).max(50).default(20).describe("Maximum number of applications to return, from 1 to 50.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit }, ctx) => {
    const { data, error } = await supabaseForUser(ctx).from("applications")
      .select("id,name,funder,amount,status,grant_id,created_at")
      .eq("user_id", callerId(ctx)).order("created_at", { ascending: false }).limit(limit);
    if (error) throw new ToolError("Could not read your applications. Try again.");
    return { content: [{ type: "text", text: data?.length ? JSON.stringify(data) : "No saved applications." }] };
  },
});