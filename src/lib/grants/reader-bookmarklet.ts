/**
 * The AutoGrant browser reader, as one bookmarklet.
 *
 * The reader runs in the tab the applicant already signed in to. It copies the
 * visible page text and the labels of written-answer fields. It never reads
 * cookies, passwords, hidden inputs or the clipboard, and it sends nothing by
 * itself: the applicant pastes the copy into the portal box in AutoGrant.
 * This follows the user-browser pattern of open tools such as browser-buddy
 * and browse-cli, with no extension and no local install.
 */

export const READER_BOOKMARKLET_SOURCE = `(() => {
  var mark = "AUTOGRANT-PAGE-SNAPSHOT-V1\\n";
  if (!document.body) { alert("This page cannot be read."); return; }
  var clean = function (v) { return String(v || "").replace(/\\s+/g, " ").trim(); };
  var textOf = function (el) { return el ? clean(el.innerText || el.textContent) : ""; };
  var byIdsNode = function (node) { return node ? textOf(node) : ""; };
  var byIds = function (el, attr) {
    return String(el.getAttribute(attr) || "").split(/\\s+/).filter(Boolean).map(function (id) {
      return byIdsNode(document.getElementById(id));
    }).filter(Boolean).join(" ");
  };
  var labelFor = function (el) {
    var text = "";
    var wrap = el.closest ? el.closest("label") : null;
    if (wrap) text = textOf(wrap);
    if (!text && el.id) {
      var nodes = document.querySelectorAll("label");
      for (var i = 0; i < nodes.length; i += 1) {
        if (nodes[i].getAttribute("for") === el.id) { text = textOf(nodes[i]); break; }
      }
    }
    if (!text) text = byIds(el, "aria-labelledby");
    if (!text) text = clean(el.getAttribute("aria-label") || el.getAttribute("placeholder") || "");
    return { label: text.slice(0, 500), help: byIds(el, "aria-describedby").slice(0, 300) };
  };
  var skip = /^(search|search the site|search this site|search grants?|filter|subscribe|newsletter|ask a question|type here|write here)\\b/i;
  var fields = [];
  var nodes = document.querySelectorAll("textarea, [contenteditable='true'], [role='textbox']");
  for (var i = 0; i < nodes.length && fields.length < 120; i += 1) {
    var el = nodes[i];
    if (el.tagName === "INPUT" && el.type === "hidden") continue;
    var info = labelFor(el);
    if (info.label.length < 3 || skip.test(info.label)) continue;
    var max = Number(el.getAttribute("maxlength") || 0);
    fields.push({
      label: info.label,
      help: info.help,
      required: !!(el.required || el.getAttribute("aria-required") === "true"),
      maxLength: max > 0 ? max : 0
    });
  }
  var snap = {
    url: location.href,
    title: clean(document.title).slice(0, 300),
    text: String(document.body.innerText || "").replace(/\\n{3,}/g, "\\n\\n").trim().slice(0, 30000),
    fields: fields
  };
  var payload = mark + JSON.stringify(snap);
  var done = function () { alert("Page copied. Paste it into the AutoGrant portal box."); };
  var show = function () {
    var box = document.createElement("textarea");
    box.value = payload;
    box.setAttribute("aria-label", "AutoGrant page copy");
    box.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:2147483647;width:calc(100vw - 16px);height:45vh;padding:10px;font:12px monospace;color:#000;background:#fff;border:3px solid #0A2E23;border-radius:8px";
    document.body.appendChild(box);
    box.focus();
    box.select();
    var copied = false;
    try { copied = document.execCommand("copy"); } catch (error) {}
    if (copied) { box.remove(); done(); }
    else { alert("Copy the selected text. Then paste it into the AutoGrant portal box."); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(payload).then(done, show);
  } else {
    show();
  }
})()`;

/** The bookmark address: one javascript: URL that runs the reader. */
export function readerBookmarkletUrl(): string {
  return `javascript:${encodeURIComponent(READER_BOOKMARKLET_SOURCE)}`;
}
