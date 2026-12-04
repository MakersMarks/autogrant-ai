import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { callerId, supabaseForUser } from "../supabase";

export default defineTool({
  name: "read_business_profile",
  title: "Read business profile",
  description: "Read the authorized applicant's saved business and funding profile, excluding contact details and account settings.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_args, ctx) => {
    const { data, error } = await supabaseForUser(ctx).from("profiles")
      .select("project_name,entity_type,industry,lifecycle_stage,location,funding_goal,funding_purpose,employee_count,months_in_business,annual_revenue,income_band,demographics")
      .eq("id", callerId(ctx)).maybeSingle();
    if (error) throw new ToolError("Could not read your business profile. Try again.");
    return { content: [{ type: "text", text: data ? JSON.stringify(data) : "No saved business profile." }] };
  },
});