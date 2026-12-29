import {
  db,
  documentAssetsTable as d,
  artworksTable as a,
} from "@workspace/db";
import { UploadDocumentAssetBody } from "@workspace/api-zod";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Request } from "express";
import { isSafeHttpOrMediaUrl } from "./validators";

const classes = UploadDocumentAssetBody.shape.documentType;
type Kind = typeof classes._output;
const policies = {
  general: ["curator"],
  condition: ["conservator"],
  entry_receipt: [],
  exit_receipt: [],
  loan_agreement: [],
  title_transfer: [],
  valuation: [],
  deaccession: [],
  insurance: [],
} satisfies Record<Kind, string[]>;
const known = Object.keys(policies);
const role = (req: Request) => req.operator?.user.role;
export const confidential = (req: Request) =>
  role(req) === "super_admin" || role(req) === "registrar";
const prefix = "/api/documents/";
export const documentPath =
  /^\/api\/documents\/([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/;
function deny(): never {
  throw Object.assign(
    new Error("Document not available for this record or role."),
    { statusCode: 403, code: "FORBIDDEN" },
  );
}
export async function checkUpload(req: Request, type: Kind, id?: number) {
  const writers: readonly string[] = policies[type];
  if (!confidential(req) && (!writers.includes(role(req) ?? "") || !id)) deny();
  if (id) {
    const [work] = await db
      .select({ id: a.id })
      .from(a)
      .where(and(eq(a.id, id), isNull(a.deletedAt)));
    if (!work) deny();
  }
}
// A legacy or restored confidential reference must not become shareable simply by changing a label.
const url = sql`(${prefix} || ${d.publicId})`;
const unencumbered = sql`NOT EXISTS (SELECT FROM valuations WHERE document_url=${url})
 AND NOT EXISTS (SELECT FROM entry_exits WHERE document_url=${url})
 AND NOT EXISTS (SELECT FROM acquisitions WHERE title_document_url=${url})
 AND NOT EXISTS (SELECT FROM insurance_policies WHERE document_url=${url})
 AND NOT EXISTS (SELECT FROM loans WHERE ${url} IN (agreement_document_url,insurance_certificate_url,facility_report_url))
 AND NOT EXISTS (SELECT FROM condition_reports c WHERE c.document_url=${url} AND (${d.documentType}<>'condition' OR c.artwork_id IS DISTINCT FROM ${d.artworkId}))`;
export function visible(req: Request) {
  const reviewed = and(eq(d.reviewed, true), inArray(d.documentType, known));
  switch (role(req)) {
    case "super_admin":
      return sql`(NOT ${d.reviewed} OR (${reviewed}))`;
    case "registrar":
      return reviewed;
    case "curator":
    case "conservator":
    case "viewer":
      return and(
        reviewed,
        inArray(
          d.documentType,
          role(req) === "viewer" ? ["general"] : ["general", "condition"],
        ),
        sql`EXISTS(SELECT FROM artworks a WHERE a.id=${d.artworkId} AND a.deleted_at IS NULL)`,
        unencumbered,
      );
    default:
      return sql`false`;
  }
}
export function vault(
  req: Request,
  {
    artworkId,
    after = 0,
    q,
    review,
  }: { artworkId?: number; after?: number; q?: string; review?: string },
) {
  if (review && role(req) !== "super_admin") deny();
  return db
    .select({
      id: d.id,
      filename: d.filename,
      documentType: d.documentType,
      reviewed: d.reviewed,
      documentUrl: sql<string>`${url}`,
    })
    .from(d)
    .where(
      and(
        visible(req),
        sql`${d.publicId} IS NOT NULL`,
        review ? eq(d.reviewed, false) : undefined,
        artworkId ? eq(d.artworkId, artworkId) : undefined,
        gt(d.id, after),
        q ? sql`strpos(lower(${d.filename}),lower(${q}))>0` : undefined,
      ),
    )
    .orderBy(d.id)
    .limit(50);
}
export async function requireLink(
  req: Request,
  raw: unknown,
  kind: Kind,
  artworkId?: number | null,
) {
  if (!raw) return;
  if (typeof raw !== "string") deny();
  const id = documentPath.exec(raw.trim())?.[1];
  if (!id) {
    if (
      confidential(req) &&
      isSafeHttpOrMediaUrl(raw) &&
      !raw.toLowerCase().includes("/documents/")
    )
      return;
    deny();
  }
  const [row] = await db
    .select({ id: d.id })
    .from(d)
    .where(
      and(
        visible(req),
        eq(d.reviewed, true),
        eq(d.publicId, id),
        eq(d.documentType, kind),
        artworkId ? eq(d.artworkId, artworkId) : isNull(d.artworkId),
      ),
    );
  if (!row) deny();
}
export async function reportAccess(
  req: Request,
  rows: readonly { documentUrl: string | null }[],
) {
  const ids = rows.flatMap(
    (r) => r.documentUrl?.match(documentPath)?.[1] ?? [],
  );
  const files = ids.length
    ? await db
        .select({
          publicId: d.publicId,
          artworkId: d.artworkId,
          filename: d.filename,
        })
        .from(d)
        .where(
          and(
            visible(req),
            eq(d.documentType, "condition"),
            inArray(d.publicId, ids),
          ),
        )
    : [];
  const links = new Map(
    files.map((f) => [`${f.artworkId}:${prefix}${f.publicId}`, f.filename]),
  );
  return (r: { artworkId: number; documentUrl: string | null }) => {
    const filename = links.get(`${r.artworkId}:${r.documentUrl}`);
    return filename
      ? { documentUrl: r.documentUrl, documentFilename: filename }
      : { documentUrl: null, documentFilename: null };
  };
}
export const hiddenLoan = {
  contactName: null,
  contactEmail: null,
  insuranceValueAed: null,
  currency: null,
  agreementDocumentUrl: null,
  insuranceCertificateUrl: null,
  facilityReportUrl: null,
  agreementSignedAt: null,
  agreementSignedByStaff: null,
  agreementSignedByCounterparty: null,
  notes: null,
  specialConditions: null,
  requestedBy: null,
  requestedByUserId: null,
  approvedBy: null,
};
export const hiddenReceipt = {
  ownerName: null,
  counterpartyName: "",
  counterpartyContact: null,
  depositorName: null,
  authorizedBy: "",
  notes: null,
  liabilityTerms: null,
  riskNotes: null,
  signedByStaff: null,
  signedByCounterparty: null,
  signedAt: null,
  documentUrl: null,
  procedureEvidence: null,
};
