/**
 * Shared in-page sign-in step for both portal browser scripts.
 *
 * It fills the saved username and password, turns off optional newsletter and
 * marketing opt-ins anywhere on the sign-in page, and submits the form. It
 * never touches a required or consent box (terms, privacy, policy, agreement),
 * never clicks a subscribe button and never returns the password. Both the
 * single-page reader and the site scan insert this same source, so the opt-out
 * behavior has one home and one test.
 */
export const PORTAL_SIGNIN_EVALUATE_SOURCE = String.raw`async ({ username, password, loginHost }) => {
  const hostMatches = (a, b) => {
    const first = String(a || "").toLowerCase().replace(/^www\./, "");
    const second = String(b || "").toLowerCase().replace(/^www\./, "");
    if (!first || !second) return false;
    return first === second || first.endsWith("." + second) || second.endsWith("." + first);
  };
  if (!hostMatches(location.hostname, loginHost)) {
    return { ok: false, reason: "wrong_site" };
  }
  const isVisible = (el) => {
    if (!el || !el.getClientRects) return false;
    if (!el.getClientRects().length) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const isDisabled = (el) =>
    Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true";
  const setValue = (el, value) => {
    const proto =
      el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value");
    el.focus();
    if (setter && setter.set) setter.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const labelText = (el) => {
    let text = "";
    const wrap = el.closest ? el.closest("label") : null;
    if (wrap) text = wrap.innerText || wrap.textContent || "";
    if (!text && el.id) {
      const nodes = document.querySelectorAll("label");
      for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].getAttribute("for") === el.id) {
          text = nodes[i].innerText || nodes[i].textContent || "";
          break;
        }
      }
    }
    if (!text) {
      const ids = String(el.getAttribute("aria-labelledby") || "")
        .split(/\s+/)
        .filter(Boolean);
      text = ids
        .map((id) => {
          const node = document.getElementById(id);
          return node ? node.innerText || node.textContent || "" : "";
        })
        .join(" ");
    }
    if (!text) text = el.getAttribute("aria-label") || "";
    return String(text || "");
  };
  const pw = Array.from(document.querySelectorAll('input[type="password"]')).find(isVisible);
  if (!pw) return { ok: false, reason: "no_password" };
  const scope = pw.form || document;
  const inputs = Array.from(
    scope.querySelectorAll(
      'input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="button"])',
    ),
  ).filter(isVisible);
  let best = null;
  let bestScore = -1;
  for (const el of inputs) {
    const meta = [
      el.name,
      el.id,
      el.getAttribute("autocomplete"),
      el.type,
      el.placeholder,
      labelText(el),
    ]
      .join(" ")
      .toLowerCase();
    let score = 0;
    if (meta.includes("username") || meta.includes("email")) score += 6;
    if (el.type === "email") score += 4;
    if (
      meta.includes("user") ||
      meta.includes("login") ||
      meta.includes("account") ||
      meta.includes("e-mail")
    ) {
      score += 3;
    }
    if (el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) setValue(best, username);
  setValue(pw, password);
  // Turn off optional newsletter and marketing opt-ins anywhere on the page.
  // Never touch a required or consent control and never click a subscribe button.
  const marketingWords = /(?:newsletter|subscribe|subscription|marketing|promotional|promotions?|product updates?|email (?:news|updates?|alerts?)|special offers?|opt[- ]?in|mailing list|special announcements)/i;
  const protectedWords = /(?:terms|conditions|privacy|policy|policies|consent|cookie|legal|agreement|acceptable use|age of majority|date of birth)/i;
  const negatedWords = /(?:^|\b)(?:do not|don't|dont|never|no thanks|no thank you|stop|opt[- ]?out|unsubscribe)(?:\b|$)/i;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
  const optionalControl = (el) =>
    !el.required && el.getAttribute("aria-required") !== "true" && !isDisabled(el);
  const controlText = (el) =>
    [
      el.getAttribute("aria-label"),
      el.getAttribute("name"),
      el.name,
      el.id,
      el.value,
      labelText(el),
      el.innerText || "",
    ].join(" ");
  const shouldClear = (el) => {
    const meta = controlText(el);
    if (!marketingWords.test(meta)) return false;
    if (protectedWords.test(meta)) return false;
    if (negatedWords.test(meta)) return false;
    return true;
  };
  const boxes = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(isVisible);
  for (const box of boxes) {
    if (!box.checked || !optionalControl(box) || !shouldClear(box)) continue;
    box.click();
    if (box.checked) {
      box.checked = false;
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  const switches = Array.from(
    document.querySelectorAll('[role="switch"], [role="checkbox"]'),
  ).filter(isVisible);
  for (const control of switches) {
    if (control.tagName === "INPUT") continue;
    if (control.getAttribute("aria-checked") !== "true") continue;
    if (!optionalControl(control) || !shouldClear(control)) continue;
    control.click();
    await settle();
    if (control.getAttribute("aria-checked") === "true" && !isDisabled(control)) {
      control.click();
      await settle();
    }
  }
  const buttons = Array.from(scope.querySelectorAll('button, input[type="submit"]')).filter(
    isVisible,
  );
  const labelOf = (el) => String(el.innerText || el.value || "").trim().toLowerCase();
  const usable = buttons.filter((el) => !marketingWords.test(labelOf(el)));
  const submit =
    usable.find((el) => String(el.getAttribute("type") || "").toLowerCase() === "submit") ||
    usable.find((el) => {
      const word = labelOf(el);
      return (
        word.includes("log in") ||
        word.includes("login") ||
        word.includes("sign in") ||
        word.includes("signin") ||
        word.includes("continue") ||
        word.includes("submit")
      );
    });
  if (submit) submit.click();
  else {
    pw.focus();
    pw.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
      }),
    );
  }
  return { ok: true };
}`;
