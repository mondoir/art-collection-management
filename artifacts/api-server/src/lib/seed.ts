import {seedCollection} from "./seed-collection";
import { lockAccounts,initialized } from "./admin-continuity";
import { count, eq } from "drizzle-orm";
import {
  db,
  orgSettingsTable,
  orgUsersTable,
  maintenanceTable,
} from "@workspace/db";
import { hashPassword } from "./auth";
import { parseCurrencyCodeOrNull } from "./money";
import { normalizeLanguageCode } from "./i18n";
import { logger } from "./logger";

const DEV_DEMO_PASSWORD = process.env["MONDOIR_DEV_PASSWORD"] || "MondoirDev!2026";

export async function seedDatabaseIfEmpty(): Promise<void> {
  if (process.env["NODE_ENV"] === "production") {
    if (process.env["MONDOIR_CM_SEED_DEMO"] !== "true") {
      return;
    }
    const explicitPw = process.env["MONDOIR_DEV_PASSWORD"]?.trim() || "";
    if (explicitPw.length < 12) {
      throw new Error(
        "MONDOIR_CM_SEED_DEMO=true in production requires an explicit MONDOIR_DEV_PASSWORD (minimum 12 characters).",
      );
    }
  }
  try {
    // 1. Ensure org_settings exists (neutral sample framing)
    const [{ value: settingsCount }] = await db
      .select({ value: count() })
      .from(orgSettingsTable);

    if (settingsCount === 0) {
      const envCurr = parseCurrencyCodeOrNull(process.env["DEFAULT_CURRENCY"] || "USD");
      if (!envCurr) throw new Error("Unsupported DEFAULT_CURRENCY for demo seed");
      const envLang = normalizeLanguageCode(process.env["DEFAULT_LANGUAGE"] || "en");
      await db.insert(orgSettingsTable).values({
        organizationName: "Example Collection Foundation",
        currencyCode: envCurr,
        currencySymbol: envCurr === "AED" ? "\u20C3" : envCurr,
        language: envLang,
        regionCountry: "",
        locale: "en",
        timezone: "UTC",
        dateFormat: "d MMM yyyy",
        taxLabel: "Tax",
        taxRatePct: 0,
        publicPortalTitle: "Mondoir Public Collection",
        publicPortalDescription:
          "Published artworks, provenance, and digital rights metadata served directly from our on-premise collection register.",
      });
    }

    // 3. Ensure dev org users exist with salted scrypt password hashes
    await db.transaction(async tx=>{
      await lockAccounts(tx);
    if(!await initialized(tx)){
      const defaultHash=await hashPassword(DEV_DEMO_PASSWORD);
      await tx.update(maintenanceTable).set({bootstrapClosed:true}).where(eq(maintenanceTable.id,1));
      await tx.insert(orgUsersTable).values([
        {
          email: "admin@mondoir.com",
          fullName: "Amir Hassan",
          role: "super_admin",
          department: "Executive Administration",
          status: "active",
          passwordHash: defaultHash,
          lastLoginAt: new Date(),
        },
        {
          email: "registrar@mondoir.com",
          fullName: "Hana Novak",
          role: "registrar",
          department: "Collections Registration",
          status: "active",
          passwordHash: defaultHash,
          lastLoginAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        },
        {
          email: "curator@mondoir.com",
          fullName: "Dr. Maria Keller",
          role: "curator",
          department: "Curatorial Affairs",
          status: "active",
          passwordHash: defaultHash,
          lastLoginAt: new Date(Date.now() - 5 * 60 * 60 * 1000),
        },
        {
          email: "conservator@mondoir.com",
          fullName: "Elena Vance",
          role: "conservator",
          department: "Conservation Studio",
          status: "active",
          passwordHash: defaultHash,
          lastLoginAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
        {
          email: "researcher@mondoir.com",
          fullName: "Sami Haddad",
          role: "viewer",
          department: "Visiting Research",
          status: "active",
          passwordHash: defaultHash,
          lastLoginAt: null,
        },
      ]);
    }
    });
    await seedCollection();
  } catch (err) {
    logger.error({ err }, "Failed to seed database");
  }
}
