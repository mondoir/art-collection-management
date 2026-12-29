// Reads the messages out of server source. Used by the translation test.
import { parse } from "@babel/parser";

const TEXT_NAMES = /^(error|message|problem|issue|replicationIssue|pendingIssue)$/;
const REFUSALS = /^(reject|refuse|fail|deny|none|off|bad|invalid|\w*(Error|Refused|Denied|Busy|Required|Setup))$/;
const CHECKS = /^(min|max|regex|refine|length|email|url|uuid)$/;

// Only the few node shapes that carry a sentence are looked at.
type Node = { type: string; [key: string]: any };

/** The sentence an expression produces, with {p0}, {p1} for what is filled in. */
function sentences(node: Node | undefined | null): string[] {
  switch (node?.type) {
    case "StringLiteral": return [node["value"]];
    case "TemplateLiteral": return [renumber(node["quasis"].map((q: Node) => q["value"].cooked).join("{p}"))];
    case "ConditionalExpression": return [...sentences(node["consequent"]), ...sentences(node["alternate"])];
    case "LogicalExpression": return sentences(node["right"]);
    case "TSAsExpression": return sentences(node["expression"]);
    case "BinaryExpression": {
      if (node["operator"] !== "+") return [];
      const [left, right] = [sentences(node["left"])[0], sentences(node["right"])[0]];
      return left === undefined && right === undefined ? [] : [renumber(`${left ?? "{p}"}${right ?? "{p}"}`)];
    }
    default: return [];
  }
}
const renumber = (text: string) => {
  let n = 0;
  return text.replace(/\{p\d?\}/g, () => `{p${n++}}`);
};
/** A sentence for a person, not a code, a key or a query. */
const readable = (text: string) => {
  const words = text.replace(/\{p\d\}/g, "");
  // "Valuation (USD): ..." puts a label before another message.
  const labelled = /^[A-Z][^:]*: \{p\d\}$/.test(text);
  return (labelled || /[a-z]{2,} [a-z]/i.test(words)) && /^["'(]?([A-Z]|\{p0\})/.test(text) && !/^(SELECT|INSERT|UPDATE|DELETE|ALTER|CREATE|SET)\b/.test(text);
};

const nameOf = (node: Node | undefined): string => node?.["name"] ?? node?.["value"] ?? "";

export function serverMessages(source: string): string[] {
  const found: string[] = [];
  const visit = (node: Node) => {
    if (node.type === "ObjectProperty" && TEXT_NAMES.test(nameOf(node["key"]))) found.push(...sentences(node["value"]));
    if (node.type === "VariableDeclarator" && (TEXT_NAMES.test(nameOf(node["id"])) || /^[A-Z_]+$/.test(nameOf(node["id"])))) found.push(...sentences(node["init"]));
    if (node.type === "ReturnStatement") found.push(...sentences(node["argument"]));
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const target: Node = node["callee"];
      const callee = nameOf(target.type === "MemberExpression" ? target["property"] : target);
      const args: Node[] = node["arguments"];
      if (REFUSALS.test(callee)) for (const arg of args) found.push(...sentences(arg));
      if (CHECKS.test(callee)) found.push(...sentences(args.at(-1)));
      if (callee === "push" && /^(errors|warnings|problems)$/.test(nameOf(target["object"]))) for (const arg of args) found.push(...sentences(arg));
    }
    for (const value of Object.values(node))
      for (const child of Array.isArray(value) ? value : [value]) if (typeof child?.type === "string") visit(child as Node);
  };
  visit(parse(source, { sourceType: "module", plugins: ["typescript"] }).program as unknown as Node);
  return found.filter(readable);
}
