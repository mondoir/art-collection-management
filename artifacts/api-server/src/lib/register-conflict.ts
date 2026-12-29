const CONFLICT = "REGISTER_CONFLICT";
const PROTECTED = ["MR001", "MR002", "MR003", CONFLICT];
export function registerConflict(error: unknown) {
  const cause = error as { code?: string; cause?: { code?: string } } | null;
  const code = cause?.cause?.code ?? cause?.code;
  if (!code || !PROTECTED.includes(code)) return;
  return {
    code: CONFLICT,
    error:
      code === "MR003"
        ? "A historical number is reserved for another record."
        : "This operation conflicts with the permanent register. Review the record in System Operations.",
  };
}
