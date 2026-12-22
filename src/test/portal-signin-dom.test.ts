// @ts-expect-error jsdom has no bundled type declarations in this project
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

import { buildPortalBrowserScript } from "@/lib/grants/portal-browser";
import { buildPortalSiteScanScript } from "@/lib/grants/portal-site-scan";

const LOGIN = "https://portal.example.com/login";
const LANDING = "https://portal.example.com/dashboard";
const LIST = "https://portal.example.com/grants";

const LOGIN_HTML = `<!doctype html>
<html>
  <body>
    <main>
      <h1>Sign in</h1>
      <form id="login-form" action="/login" method="post">
        <label for="email">Email</label>
        <input id="email" type="email" name="email" autocomplete="username" />
        <label for="password">Password</label>
        <input id="password" type="password" name="password" autocomplete="current-password" />
        <label><input id="newsletter" name="newsletter" type="checkbox" checked /> Send me the newsletter</label>
        <label><input id="marketing" name="marketing" type="checkbox" checked /> Receive marketing and promotional emails</label>
        <label><input id="remember" name="remember" type="checkbox" checked /> Remember me on this device</label>
        <label><input id="opt-out" name="opt_out" type="checkbox" checked /> Do not send me newsletters</label>
        <label><input id="terms" name="terms" type="checkbox" required checked /> I agree to the updated Terms of Service</label>
        <label><input id="consent" name="consent" type="checkbox" checked /> I accept the Privacy Policy and promotional terms</label>
        <button id="subscribe-btn" type="button">Subscribe to our newsletter</button>
        <button id="login-btn" type="submit">Log in</button>
      </form>
      <footer>
        <label><input id="footer-newsletter" name="footer_newsletter" type="checkbox" checked /> Newsletter signup</label>
        <label><input id="footer-test" name="footer_test" type="checkbox" checked /> Send me product updates and special offers</label>
        <button id="sw-marketing" type="button" role="switch" aria-checked="true" aria-label="Marketing emails">Marketing emails</button>
        <button id="rc-updates" type="button" role="checkbox" aria-checked="true">Product updates</button>
        <button id="sw-required" type="button" role="switch" aria-checked="true" aria-required="true" aria-label="Promotional emails">Promotional emails</button>
        <label style="display: none"><input id="hidden-newsletter" name="hidden_newsletter" type="checkbox" checked /> Hidden newsletter</label>
      </footer>
    </main>
  </body>
</html>`;

const LIST_HTML = `<!doctype html>
<html>
  <body>
    <h1>Grants</h1>
    <p>Small business grants are listed here.</p>
  </body>
</html>`;

describe("portal sign-in script on a real page", () => {
  it(
    "page reader turns off optional marketing opt-ins anywhere on the page and keeps consent and remember boxes",
    async () => {
      const portal = new FakePortal({
        loginUrl: LOGIN,
        landingUrl: LANDING,
        loginHtml: LOGIN_HTML,
        pages: {},
      });
      const script = buildPortalBrowserScript({
        loginUrl: LOGIN,
        username: "magoneesupport@gmail.com",
        password: "secret-password",
      });
      const result = await runScript(script, portal);
      expect(result).toMatchObject({ status: "ok" });
      assertSignInBehavior(portal);
    },
    15_000,
  );

  it(
    "site scan turns off optional marketing opt-ins anywhere on the page and keeps consent and remember boxes",
    async () => {
      const portal = new FakePortal({
        loginUrl: LOGIN,
        landingUrl: LANDING,
        loginHtml: LOGIN_HTML,
        pages: { [LIST]: LIST_HTML },
      });
      const script = buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "magoneesupport@gmail.com",
        password: "secret-password",
      });
      const result = await runScript(script, portal);
      expect(result).toMatchObject({ status: "ok", pagesVisited: 1 });
      assertSignInBehavior(portal);
    },
    15_000,
  );
});

function assertSignInBehavior(portal: FakePortal) {
  const doc = portal.domFor(LOGIN);
  const input = (id: string) => doc.getElementById(id) as HTMLInputElement;
  const checked = (id: string) => input(id).checked;
  const aria = (id: string) => doc.getElementById(id)?.getAttribute("aria-checked");

  expect(input("email").value).toBe("magoneesupport@gmail.com");
  expect(input("password").value).toBe("secret-password");

  // Optional marketing boxes and switches are off, inside the form and outside it.
  expect(checked("newsletter")).toBe(false);
  expect(checked("marketing")).toBe(false);
  expect(checked("footer-newsletter")).toBe(false);
  expect(checked("footer-test")).toBe(false);
  expect(aria("sw-marketing")).toBe("false");
  expect(aria("rc-updates")).toBe("false");

  // Required consent, legal consent, remember-me and hidden boxes stay as they were.
  expect(checked("terms")).toBe(true);
  expect(checked("consent")).toBe(true);
  expect(checked("remember")).toBe(true);
  expect(checked("opt-out")).toBe(true);
  expect(checked("hidden-newsletter")).toBe(true);
  expect(aria("sw-required")).toBe("true");
  // A slow switch is clicked once and is not clicked back on.
  expect(portal.clicks.filter((click) => click.isButton && click.id === "sw-marketing")).toHaveLength(1);

  // The login button was clicked once and no subscribe button was clicked.
  expect(portal.clicks.filter((click) => click.isButton && click.id === "login-btn")).toHaveLength(1);
  expect(
    portal.clicks.some((click) => click.isButton && /subscribe|newsletter/iu.test(click.text)),
  ).toBe(false);
  expect(portal.clicks.some((click) => click.id === "subscribe-btn")).toBe(false);
  expect(portal.navigations).toContain(LOGIN);
}

async function runScript(script: string, portal: FakePortal): Promise<Record<string, unknown>> {
  const runner = new Function(`return (${script});`)() as (args: {
    page: FakePortal;
  }) => Promise<Record<string, unknown>>;
  return runner({ page: portal });
}

type PortalConfig = {
  loginUrl: string;
  landingUrl: string;
  loginHtml: string;
  pages: Record<string, string>;
};

type ClickLog = { id: string; text: string; isButton: boolean };

/** A fake browser page whose evaluate calls run against a real JSDOM document. */
class FakePortal {
  private dom!: JSDOM;
  private readonly doms = new Map<string, JSDOM>();
  readonly navigations: string[] = [];
  readonly clicks: ClickLog[] = [];
  private urlValue: string;
  private submitted = false;

  constructor(private readonly config: PortalConfig) {
    this.urlValue = config.loginUrl;
    this.load(config.loginUrl);
  }

  private htmlFor(url: string): string {
    if (url === this.config.loginUrl) return this.config.loginHtml;
    if (url === this.config.landingUrl) {
      return "<!doctype html><html><body><h1>Welcome</h1><p>Signed in.</p></body></html>";
    }
    return (
      this.config.pages[url] ??
      `<!doctype html><html><body><p>Missing page ${url}</p></body></html>`
    );
  }

  private load(url: string): JSDOM {
    const dom = new JSDOM(this.htmlFor(url), {
      url,
      runScripts: "outside-only",
      pretendToBeVisual: true,
    });
    const win = dom.window as unknown as Window & typeof globalThis;
    Object.defineProperty(win.Element.prototype, "getClientRects", {
      configurable: true,
      value(this: Element) {
        let node: Element | null = this;
        while (node) {
          const style = win.getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden") return [];
          node = node.parentElement;
        }
        return [{}];
      },
    });
    if (!("innerText" in win.HTMLElement.prototype)) {
      Object.defineProperty(win.HTMLElement.prototype, "innerText", {
        configurable: true,
        get(this: HTMLElement) {
          return this.textContent ?? "";
        },
        set(this: HTMLElement, value: string) {
          this.textContent = value;
        },
      });
    }
    win.document.querySelectorAll('[role="switch"], [role="checkbox"]').forEach((element) => {
      if (element.tagName === "INPUT") return;
      element.addEventListener("click", () => {
        const toggle = () => {
          const next = element.getAttribute("aria-checked") === "true" ? "false" : "true";
          element.setAttribute("aria-checked", next);
        };
        if (element.id === "sw-marketing") win.setTimeout(toggle, 40);
        else toggle();
      });
    });
    win.document.addEventListener(
      "click",
      (event) => {
        const target = event.target as HTMLElement | null;
        const button = target?.closest?.('button, input[type="submit"]') as HTMLElement | null;
        const text = String(
          button?.getAttribute("aria-label") ||
            button?.textContent ||
            target?.getAttribute?.("aria-label") ||
            target?.id ||
            "",
        ).trim();
        const type = String(target?.getAttribute?.("type") || "").toLowerCase();
        this.clicks.push({
          id: String(target?.id || button?.id || ""),
          text,
          isButton: target?.tagName === "BUTTON" || (target?.tagName === "INPUT" && type === "submit"),
        });
        if (button && String(button.getAttribute("type") || "").toLowerCase() === "submit") {
          event.preventDefault();
          this.submitted = true;
        }
      },
      true,
    );
    win.document.addEventListener("submit", (event) => event.preventDefault(), true);
    this.urlValue = url;
    this.dom = dom;
    this.doms.set(url, dom);
    return dom;
  }

  url(): string {
    return this.urlValue;
  }

  async goto(next: string): Promise<null> {
    this.navigations.push(next);
    this.load(next);
    return null;
  }

  async waitForNavigation(): Promise<null> {
    if (this.submitted) {
      this.submitted = false;
      this.load(this.config.landingUrl);
    }
    return null;
  }

  async waitForLoadState(): Promise<null> {
    return null;
  }

  async evaluate(fn: (arg?: unknown) => unknown, arg?: unknown): Promise<unknown> {
    const win = this.dom.window as unknown as Window & typeof globalThis & {
      __portalArg?: unknown;
    };
    const source = `(${fn.toString()})(window.__portalArg)`;
    win.__portalArg = arg;
    try {
      return await win.eval(source);
    } finally {
      delete win.__portalArg;
    }
  }

  domFor(url: string): Document {
    const dom = this.doms.get(url);
    if (!dom) throw new Error(`No page loaded for ${url}`);
    return dom.window.document;
  }
}
