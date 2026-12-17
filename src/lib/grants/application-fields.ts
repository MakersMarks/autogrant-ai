import { htmlToText } from "./document-text";

export type ApplicationField = {
  id: string;
  label: string;
  required: boolean;
  maxCharacters?: number;
  maxWords?: number;
};

function attributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const body = tag.replace(/^<[a-z][\w-]*/iu, "").replace(/\/?\s*>$/u, "");
  for (const match of body.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gu)) {
    const name = match[1]?.toLowerCase();
    if (name) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

function positiveInteger(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/u.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

const opening = (name: string) => `<${name}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`;

function visibleText(value: string): string {
  return htmlToText(value).replace(/\s+/gu, " ").trim();
}

/** Recognize a single identifiable server-rendered application form. */
export function readApplicationFields(html: string): ApplicationField[] | undefined {
  const visible = html
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(
      /<(script|style|template|noscript|textarea)\b([^>]*)>[\s\S]*?<\/\1\s*>/giu,
      (match, name: string, attrs: string) =>
        name.toLowerCase() === "textarea" ? `<textarea${attrs}></textarea>` : "",
    );

  const forms = Array.from(
    visible.matchAll(new RegExp(`(${opening("form")})([\\s\\S]*?)</form\\s*>`, "giu")),
  ).filter((form) => {
    const props = attributes(form[1] ?? "");
    const identity = ["action", "id", "name"].map((key) => props.get(key) ?? "").join(" ");
    return (
      /(?:application|submission|\bprojects\b)/iu.test(identity) &&
      /<textarea\b/iu.test(form[2] ?? "")
    );
  });
  if (forms.length !== 1) return undefined;

  const body = forms[0]?.[2] ?? "";
  const labels = new Map<string, string>();
  for (const label of body.matchAll(
    new RegExp(`(${opening("label")})([\\s\\S]*?)</label\\s*>`, "giu"),
  )) {
    const id = attributes(label[1] ?? "").get("for");
    if (id) labels.set(id, visibleText(label[2] ?? ""));
  }

  const fields: ApplicationField[] = [];
  for (const tag of body.matchAll(new RegExp(opening("textarea"), "giu"))) {
    const props = attributes(tag[0]);
    if (
      props.has("disabled") ||
      props.has("hidden") ||
      props.has("readonly") ||
      props.get("aria-hidden") === "true"
    )
      continue;
    const id = props.get("id");
    const rawLabel = id ? labels.get(id) : undefined;
    const label = rawLabel?.replace(/^\*\s*|\s*\*$/gu, "").trim();
    // Stop on a field without a usable label. A partial list could hide a requirement.
    if (
      !id ||
      !label ||
      label.length < 5 ||
      label.length > 300 ||
      fields.some((field) => field.id === id || field.label === label)
    )
      return undefined;
    const maxCharacters = positiveInteger(props.get("maxlength"));
    const maxWords = positiveInteger(props.get("data-max-words"));
    fields.push({
      id,
      label,
      required:
        props.has("required") ||
        props.get("aria-required") === "true" ||
        /^\s*\*|\*\s*$/u.test(rawLabel ?? ""),
      ...(maxCharacters === undefined ? {} : { maxCharacters }),
      ...(maxWords === undefined ? {} : { maxWords }),
    });
  }
  return fields.length > 0 && fields.length <= 40 ? fields : undefined;
}
