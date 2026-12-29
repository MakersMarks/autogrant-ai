import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanSearchLinks,
  normalizeSearchUrl,
  resetSearchState,
  searchProviders,
  searchWeb,
} from "./search-client.mjs";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test("normalises and cleans search links", () => {
  assert.equal(normalizeSearchUrl("https://Example.org/grant/?utm=1#top"), "https://Example.org/grant");
  const links = cleanSearchLinks(
    [
      { url: "https://example.org/grant/?x=1", title: " Example Grant " },
      { url: "https://example.org/grant/", title: "Duplicate" },
      { url: "https://grantwatch.com/iowa-small-business-grants" },
      { url: "https://example.org/blog/new-grant-program" },
      { url: "http://insecure.example.org/grant" },
      { url: "https://city.gov/grants/facade-improvement", title: "Facade" },
    ],
    5,
  );
  assert.deepEqual(
    links.map((link) => link.url),
    ["https://example.org/grant", "https://city.gov/grants/facade-improvement"],
  );
  assert.equal(links[0].host, "example.org");
  assert.equal(links[0].title, "Example Grant");
});

test("uses Exa first when its key is set and returns its links", async () => {
  resetSearchState();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(String(url));
    if (String(url).includes("api.exa.ai")) {
      assert.equal(JSON.parse(options.body).query, "Iowa small business grant");
      return jsonResponse({
        results: [
          { url: "https://example.org/iowa-grant?ref=1", title: "Iowa Grant" },
          { url: "https://grantwatch.com/iowa-small-business-grants", title: "Index" },
        ],
      });
    }
    throw new Error("should not reach another provider");
  };
  const result = await searchWeb({
    query: "Iowa small business grant",
    env: { EXA_API_KEY: "exa-key", BRAVE_SEARCH_API_KEY: "brave-key" },
    fetchImpl,
  });
  assert.equal(result.provider, "exa");
  assert.deepEqual(result.links.map((link) => link.url), ["https://example.org/iowa-grant"]);
  assert.equal(calls.length, 1);
});

test("falls back from a key-refused Brave key to the keyless search", async () => {
  resetSearchState();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), headers: options?.headers ?? {} });
    if (String(url).includes("api.search.brave.com")) {
      return jsonResponse({ type: "ErrorResponse" }, 402);
    }
    if (String(url).includes("lite.duckduckgo.com")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          '<a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fgrant">Example Grant</a>',
      };
    }
    throw new Error("unexpected");
  };
  const first = await searchWeb({
    query: "example grant",
    env: { BRAVE_SEARCH_API_KEY: "empty-credit-key" },
    fetchImpl,
  });
  assert.equal(first.provider, "duckduckgo");
  assert.deepEqual(first.links.map((link) => link.url), ["https://example.org/grant"]);
  assert.equal(first.failures[0].provider, "brave");
  assert.match(first.failures[0].error, /402/u);

  // The refused key is not tried again in the same run.
  calls.length = 0;
  const second = await searchWeb({
    query: "another grant",
    env: { BRAVE_SEARCH_API_KEY: "empty-credit-key" },
    fetchImpl,
  });
  assert.equal(second.provider, "duckduckgo");
  assert.equal(calls.some((call) => call.url.includes("api.search.brave.com")), false);
});

test("throws with every provider's reason when all providers fail", async () => {
  resetSearchState();
  const fetchImpl = async (url) => {
    if (String(url).includes("api.exa.ai")) return jsonResponse({}, 500);
    return { ok: false, status: 202, text: async () => "" };
  };
  await assert.rejects(
    searchWeb({
      query: "x",
      env: { EXA_API_KEY: "exa-key" },
      fetchImpl,
    }),
    /web search failed \(exa: .*duckduckgo: keyless search answered HTTP 202/u,
  );
});

test("lists Exa, then Brave, then the keyless fallback", () => {
  assert.deepEqual(searchProviders({}), ["duckduckgo"]);
  assert.deepEqual(searchProviders({ EXA_API_KEY: "a", BRAVE_SEARCH_API_KEY: "b" }), [
    "exa",
    "brave",
    "duckduckgo",
  ]);
});
