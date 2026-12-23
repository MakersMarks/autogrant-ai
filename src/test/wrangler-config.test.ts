import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from the repository root, which is where Workers Builds reads this
// file; `import.meta.url` is not a file: URL under the jsdom environment.
const CONFIG_PATH = path.resolve(process.cwd(), "wrangler.jsonc");

type WranglerConfig = {
  name?: string;
  main?: string;
  assets?: { binding?: string; directory?: string; html_handling?: string };
  no_bundle?: boolean;
  keep_vars?: boolean;
  compatibility_flags?: string[];
};

// The file uses only full-line `//` comments, so removing those lines is enough
// to parse it as JSON. A trailing comment or a stray comma makes this throw,
// which is the point: config errors should fail here, not on a production build.
function readConfig(): WranglerConfig {
  const source = readFileSync(CONFIG_PATH, "utf8");
  const withoutComments = source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  return JSON.parse(withoutComments) as WranglerConfig;
}

describe("wrangler.jsonc", () => {
  it("parses once its comment lines are removed", () => {
    expect(() => readConfig()).not.toThrow();
  });

  it("targets the deployed Worker and Nitro's build output", () => {
    const config = readConfig();

    expect(config.name).toBe("makersmarks-autogrant-ai");
    expect(config.main).toBe(".output/server/index.mjs");
    expect(config.assets).toEqual({
      binding: "ASSETS",
      directory: ".output/public",
      html_handling: "drop-trailing-slash",
    });
    expect(config.no_bundle).toBe(true);
  });

  it("keeps dashboard-managed variables instead of deleting them on deploy", () => {
    expect(readConfig().keep_vars).toBe(true);
  });

  it("lets the site audit fetch our own public address", () => {
    expect(readConfig().compatibility_flags).toContain("global_fetch_strictly_public");
  });
});
