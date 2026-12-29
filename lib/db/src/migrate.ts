import { loadMigrations } from "./migration-content";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db as database } from "./index";

/**
 * Applies committed versioned SQL migrations from lib/db/drizzle/ in lexicographical order.
 * Tracks applied filenames in _mondoir_migrations so each migration runs exactly once.
 * On pre-existing databases that already have the baseline schema (artworks + user_sessions),
 * marks 0000_* baseline files as applied without re-creating existing tables.
 */
export async function runVersionedMigrations(
  migrationsDir?: string,
): Promise<string[]> {
  const candidates = [
    migrationsDir,
    path.resolve(process.cwd(), "../../lib/db/drizzle"),
    path.resolve(process.cwd(), "lib/db/drizzle"),
    "/app/drizzle",
  ].filter(Boolean) as string[];

  const dir = migrationsDir ?? candidates.find((p) => fs.existsSync(p));
  if (!dir) throw Error("Missing migration directory");
  const files = loadMigrations(dir);
  return database.transaction(async (db) => {
    await db.execute(sql`SELECT pg_advisory_xact_lock(743127610)`);

    await db.execute(sql`
    CREATE TABLE IF NOT EXISTS _mondoir_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

    await db.execute(
      sql`ALTER TABLE _mondoir_migrations ADD COLUMN IF NOT EXISTS checksum text`,
    );
    const { rows } = await db.execute(
      sql`SELECT filename,checksum FROM _mondoir_migrations ORDER BY filename COLLATE "C"`,
    );
    for (const [index, entry] of rows.entries()) {
      const file = files[index];
      if (!file || entry.filename !== file.name)
        throw Error("Missing or out-of-sequence migration");
      if (entry.checksum === null) {
        if (!file.legacy) throw Error("Missing migration checksum");
        await db.execute(
          sql`UPDATE _mondoir_migrations SET checksum=${file.digest} WHERE filename=${file.name}`,
        );
      } else if (entry.checksum !== file.digest)
        throw Error(`Migration checksum mismatch: ${file.name}`);
    }
    await db.execute(
      sql`ALTER TABLE _mondoir_migrations ALTER COLUMN checksum SET NOT NULL`,
    );

    // Check if artworks table already exists and whether legacy upgrade DDL is needed (R3/S1)
    const baselineCheck = await db.execute(sql`
    SELECT
      EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'artworks') AS has_artworks,
      EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_sessions') AS has_sessions,
      EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'document_assets' AND column_name = 'artwork_id') AS has_doc_artwork_id
  `);
    const row = baselineCheck.rows[0] as
      | {
          has_artworks?: boolean;
          has_sessions?: boolean;
          has_doc_artwork_id?: boolean;
        }
      | undefined;
    const hasBaselineSchema = Boolean(row?.has_artworks);
    const hasSessions = Boolean(row?.has_sessions);
    const hasDocArtworkId = Boolean(row?.has_doc_artwork_id);

    // Transactional, idempotent upgrade from any pre-migration DB (R3/S1)
    if (hasBaselineSchema && (!hasSessions || !hasDocArtworkId)) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`
        CREATE TABLE IF NOT EXISTS "user_sessions" (
          "id" text PRIMARY KEY NOT NULL,
          "user_id" integer NOT NULL REFERENCES "public"."org_users"("id") ON DELETE cascade,
          "csrf_token" text NOT NULL,
          "ip_address" text,
          "user_agent" text,
          "expires_at" timestamp with time zone NOT NULL,
          "revoked_at" timestamp with time zone,
          "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
          "created_at" timestamp with time zone DEFAULT now() NOT NULL
        )
      `);
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_user_sessions_user_id" ON "user_sessions" USING btree ("user_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_user_sessions_expires_at" ON "user_sessions" USING btree ("expires_at")`,
        );

        await tx.execute(
          sql`ALTER TABLE org_users ADD COLUMN IF NOT EXISTS password_hash text`,
        );
        await tx.execute(
          sql`ALTER TABLE org_users ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0`,
        );
        await tx.execute(
          sql`ALTER TABLE org_users ADD COLUMN IF NOT EXISTS locked_until timestamptz`,
        );
        await tx.execute(
          sql`ALTER TABLE org_users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false`,
        );

        await tx.execute(
          sql`ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS public_id text`,
        );
        await tx.execute(
          sql`ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS display_path text`,
        );
        await tx.execute(
          sql`ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS thumb_path text`,
        );
        await tx.execute(
          sql`ALTER TABLE media_assets ALTER COLUMN display_data_base64 SET DEFAULT ''`,
        );
        await tx.execute(
          sql`ALTER TABLE media_assets ALTER COLUMN thumb_data_base64 SET DEFAULT ''`,
        );

        await tx.execute(
          sql`ALTER TABLE document_assets ADD COLUMN IF NOT EXISTS public_id text`,
        );
        await tx.execute(
          sql`ALTER TABLE document_assets ADD COLUMN IF NOT EXISTS storage_path text`,
        );
        await tx.execute(
          sql`ALTER TABLE document_assets ADD COLUMN IF NOT EXISTS artwork_id integer REFERENCES "public"."artworks"("id")`,
        );
        await tx.execute(
          sql`ALTER TABLE document_assets ALTER COLUMN data_base64 SET DEFAULT ''`,
        );

        // De-duplicate any legacy artworks.public_slug collisions before adding unique index (S1)
        await tx.execute(sql`
        WITH dupes AS (
          SELECT id, public_slug, ROW_NUMBER() OVER (PARTITION BY public_slug ORDER BY id) AS rn
          FROM artworks
          WHERE public_slug IS NOT NULL
        )
        UPDATE artworks a
        SET public_slug = a.public_slug || '-' || a.id::text
        FROM dupes d
        WHERE a.id = d.id AND d.rn > 1
      `);

        await tx.execute(
          sql`CREATE UNIQUE INDEX IF NOT EXISTS "artworks_public_slug_unique" ON "artworks" USING btree ("public_slug") WHERE "public_slug" IS NOT NULL`,
        );
        await tx.execute(
          sql`CREATE UNIQUE INDEX IF NOT EXISTS "media_assets_public_id_unique" ON "media_assets" USING btree ("public_id") WHERE "public_id" IS NOT NULL`,
        );
        await tx.execute(
          sql`CREATE UNIQUE INDEX IF NOT EXISTS "document_assets_public_id_unique" ON "document_assets" USING btree ("public_id") WHERE "public_id" IS NOT NULL`,
        );

        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_document_assets_artwork_id" ON "document_assets" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_media_assets_artwork_id" ON "media_assets" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_artworks_deleted_status" ON "artworks" USING btree ("deleted_at","status")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_artworks_is_published" ON "artworks" USING btree ("is_published")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_artworks_current_location" ON "artworks" USING btree ("current_location_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_movements_artwork_id" ON "movements" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_condition_reports_artwork_id" ON "condition_reports" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_loans_artwork_id" ON "loans" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_loans_status" ON "loans" USING btree ("status")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_valuations_artwork_id" ON "valuations" USING btree ("artwork_id")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_audit_logs_created_at" ON "audit_logs" USING btree ("created_at")`,
        );
        await tx.execute(
          sql`CREATE INDEX IF NOT EXISTS "idx_audit_logs_procedure" ON "audit_logs" USING btree ("procedure")`,
        );
      });
    }

    const newlyApplied: string[] = [];
    for (const { name, digest, contents } of files.slice(rows.length)) {
      if (!(name.startsWith("0000_") && hasBaselineSchema)) {
        for (const statement of contents
          .split("--> statement-breakpoint")
          .map((text) => text.trim())
          .filter(Boolean)) {
          await db.execute(sql.raw(statement));
        }
        newlyApplied.push(name);
      }
      await db.execute(
        sql`INSERT INTO _mondoir_migrations(filename,checksum) VALUES (${name},${digest})`,
      );
    }
    return newlyApplied;
  });
}
