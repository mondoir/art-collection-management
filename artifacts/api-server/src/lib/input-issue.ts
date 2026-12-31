type Issue = { code?: string; path: PropertyKey[]; message: string };

/** The first problem with a request, naming the field when the sentence does not. */
export function inputIssue(error: { issues: Issue[] }, fallback: string): string {
  const issue = error.issues[0];
  if (!issue) return fallback;
  // The library's own sentences ("Invalid input: ...") say nothing about which field.
  const generic = /^(Invalid |Too (small|big)|Required$)/.test(issue.message);
  return generic && issue.path.length ? `${issue.path.map(String).join(".")}: ${issue.message}` : issue.message;
}
