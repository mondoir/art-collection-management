import { db, orgSettingsTable as settings, orgUsersTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { parseCurrencyCodeOrNull } from "./money";
import { resolveDefaultLanguage } from "./i18n";
export type CurrencyTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];
export function currencyError(
  message: string,
  statusCode = 409,
  code = "CURRENCY_CONFIGURATION",
): never {
  throw Object.assign(new Error(message), { statusCode, code });
}
export function requireCurrency(value: unknown) {
  const code = parseCurrencyCodeOrNull(value);
  if (!code)
    currencyError(
      "A valid organisation currency is required. Ask a super administrator to review Settings.",
    );
  return code;
}
export async function organisationCurrency(
  tx: Pick<typeof db, "select">,
  explicit?: string | null,
) {
  // A share lock lasts through the caller's commit. Even explicit prices require a configured organisation.
  const rows = await tx
    .select({ code: settings.currencyCode })
    .from(settings)
    .limit(2)
    .for("share");
  if (rows.length !== 1)
    currencyError(
      "Expected one organisation. Review currency settings before continuing.",
    );
  const base = requireCurrency(rows[0]!.code);
  return explicit == null ? base : requireCurrency(explicit);
}
// Existing installations with no settings must not inherit an installer default on first read.
export async function ensureOrganisation(
  tx: CurrencyTransaction,
  bootstrap = false,
) {
  await tx.execute(sql`LOCK TABLE org_settings IN SHARE ROW EXCLUSIVE MODE`);
  const rows = await tx.select().from(settings).limit(2);
  if (rows.length > 1)
    currencyError(
      "Multiple organisations found. Reconcile settings before continuing.",
    );
  if (rows[0]) return rows[0];
  const fresh =
    bootstrap &&
    !(await tx.select({ id: orgUsersTable.id }).from(orgUsersTable).limit(1))
      .length;
  const code = fresh
    ? (parseCurrencyCodeOrNull(process.env["DEFAULT_CURRENCY"]) ?? "")
    : "";
  const [created] = await tx
    .insert(settings)
    .values({
      currencyCode: code,
      currencySymbol: code,
      language: resolveDefaultLanguage(),
    })
    .returning();
  return created!;
}
