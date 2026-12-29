import { pgTable, serial, integer, boolean, text, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

export const mediaAssetsTable = pgTable(
  "media_assets",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").unique(),
    artworkId: integer("artwork_id").references(() => artworksTable.id),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    originalBytes: integer("original_bytes").notNull(),
    displayBytes: integer("display_bytes").notNull(),
    thumbBytes: integer("thumb_bytes").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    // Null for thumbnails stored before migration 0028. Only their length was recorded.
    thumbChecksumSha256: text("thumb_checksum_sha256"),
    displayPath: text("display_path"),
    thumbPath: text("thumb_path"),
    displayDataBase64: text("display_data_base64").notNull().default(""),
    thumbDataBase64: text("thumb_data_base64").notNull().default(""),
    uploadedByEmail: text("uploaded_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_media_assets_artwork_id").on(t.artworkId)],
);

export type MediaAssetRow = typeof mediaAssetsTable.$inferSelect;
export type InsertMediaAssetRow = typeof mediaAssetsTable.$inferInsert;

export const documentAssetsTable = pgTable(
  "document_assets",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").unique(),
    artworkId: integer("artwork_id").references(() => artworksTable.id),
    reviewed: boolean("reviewed").notNull().default(false),
    documentType: text("document_type").notNull().default("general"),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull().default("application/pdf"),
    byteSize: integer("byte_size").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    storagePath: text("storage_path"),
    dataBase64: text("data_base64").notNull().default(""),
    uploadedByEmail: text("uploaded_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_document_assets_artwork_id").on(t.artworkId)],
);

export type DocumentAssetRow = typeof documentAssetsTable.$inferSelect;
export type InsertDocumentAssetRow = typeof documentAssetsTable.$inferInsert;
