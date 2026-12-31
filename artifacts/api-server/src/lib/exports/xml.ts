// Small helpers that keep every value escaped on its way into XML.
// Characters XML 1.0 does not allow are dropped.
const illegal = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

export const escape = (value: string) =>
  value.replace(illegal, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Attributes = Record<string, string | null | undefined>;
const attributes = (list: Attributes) =>
  Object.entries(list).map(([key, value]) => (value ? ` ${key}="${escape(value)}"` : "")).join("");

/** An element around other elements. Nothing inside means no element. */
export function el(name: string, content: (string | false | null | undefined)[] | string, list: Attributes = {}) {
  const inner = Array.isArray(content) ? content.filter(Boolean).join("") : content;
  return inner ? `<${name}${attributes(list)}>${inner}</${name}>` : "";
}
/** An element holding one value. No value means no element. */
export const leaf = (name: string, value: string | null | undefined, list: Attributes = {}) =>
  value ? el(name, escape(value), list) : "";
/** An element that only points somewhere. */
export const link = (name: string, resource: string | null | undefined, attribute = "rdf:resource") =>
  resource ? `<${name}${attributes({ [attribute]: resource })}/>` : "";
