import * as tables from "@workspace/db";
/**
 * The revision every new archive declares. What a reader requires follows from
 * the revision, never from the application version, which unreleased builds share.
 *   1, 2  older layouts; before 3 a record may take the organisation's currency
 *   3     explicit currency on every record
 *   4     counterparties is mandatory, rows and count, also when empty
 *   5     authorities, their links and links between works, exhibitions and standard descriptions are mandatory, rows and count
 *   6     the ownership history is mandatory, rows and count
 *   7     shipments, insurance claims and their works are mandatory, rows and count
 * A dataset added later names its revision in `since`. An older archive may lack
 * both its rows and its count. One that has either must have both.
 */
export const MANIFEST_VERSION = 7;

/**
 * R8-03: Single canonical manifest of EVERY dataset table written by createBackupSnapshot
 * and deleted/restored by restoreBackupArchiveTransactional. Both archive.data[dataKey]
 * and archive.counts[countKey] are mandatory (including zero-length arrays) so an
 * incomplete archive can never silently empty any procedural or catalogue table.
 */
export const ARCHIVE_DATASET_MANIFEST = [
  {
    table: tables.orgSettingsTable,
    dataKey: "orgSettings",
    countKey: "orgSettings",
  },
  { table: tables.orgUsersTable, dataKey: "orgUsers", countKey: "users" },
  { table: tables.counterpartiesTable, dataKey: "counterparties", countKey: "counterparties", since: 4 },
  { table: tables.locationsTable, dataKey: "locations", countKey: "locations" },
  { table: tables.artworksTable, dataKey: "artworks", countKey: "artworks" },
  { table: tables.authoritiesTable, dataKey: "authorities", countKey: "authorities", since: 5 },
  { table: tables.artworkAuthoritiesTable, dataKey: "artworkAuthorities", countKey: "artworkAuthorities", since: 5 },
  { table: tables.artworkRelationsTable, dataKey: "artworkRelations", countKey: "artworkRelations", since: 5 },
  { table: tables.exhibitionsTable, dataKey: "exhibitions", countKey: "exhibitions", since: 5 },
  { table: tables.exhibitionVenuesTable, dataKey: "exhibitionVenues", countKey: "exhibitionVenues", since: 5 },
  { table: tables.exhibitionObjectsTable, dataKey: "exhibitionObjects", countKey: "exhibitionObjects", since: 5 },
  { table: tables.exhibitionRecordsTable, dataKey: "exhibitionRecords", countKey: "exhibitionRecords", since: 5 },
  { table: tables.artworkDescriptionsTable, dataKey: "artworkDescriptions", countKey: "artworkDescriptions", since: 5 },
  { table: tables.provenanceEntriesTable, dataKey: "provenanceEntries", countKey: "provenanceEntries", since: 6 },
  { table: tables.movementsTable, dataKey: "movements", countKey: "movements" },
  {
    table: tables.entryExitsTable,
    dataKey: "entryExits",
    countKey: "entryExits",
  },
  {
    table: tables.conditionReportsTable,
    dataKey: "conditionReports",
    countKey: "conditionReports",
  },
  { table: tables.loansTable, dataKey: "loans", countKey: "loans" },
  {
    table: tables.valuationsTable,
    dataKey: "valuations",
    countKey: "valuations",
  },
  {
    table: tables.mediaAssetsTable,
    dataKey: "mediaAssets",
    countKey: "mediaAssets",
  },
  {
    table: tables.documentAssetsTable,
    dataKey: "documentAssets",
    countKey: "documentAssets",
  },
  { table: tables.auditLogsTable, dataKey: "auditLogs", countKey: "auditLogs" },
  {
    table: tables.acquisitionsTable,
    dataKey: "acquisitions",
    countKey: "acquisitions",
  },
  {
    table: tables.locationAuditsTable,
    dataKey: "locationAudits",
    countKey: "locationAudits",
  },
  {
    table: tables.documentationPlansTable,
    dataKey: "documentationPlans",
    countKey: "documentationPlans",
  },
  { table: tables.incidentsTable, dataKey: "incidents", countKey: "incidents" },
  {
    table: tables.checklistProgressTable,
    dataKey: "checklistProgress",
    countKey: "checklistProgress",
  },
  {
    table: tables.loanObjectsTable,
    dataKey: "loanObjects",
    countKey: "loanObjects",
  },
  {
    table: tables.entryExitObjectsTable,
    dataKey: "entryExitObjects",
    countKey: "entryExitObjects",
  },
  {
    table: tables.collectionUsesTable,
    dataKey: "collectionUses",
    countKey: "collectionUses",
  },
  {
    table: tables.collectionReviewsTable,
    dataKey: "collectionReviews",
    countKey: "collectionReviews",
  },
  {
    table: tables.conservationTreatmentsTable,
    dataKey: "conservationTreatments",
    countKey: "conservationTreatments",
  },
  {
    table: tables.insurancePoliciesTable,
    dataKey: "insurancePolicies",
    countKey: "insurancePolicies",
  },
  {
    table: tables.emergencyPlansTable,
    dataKey: "emergencyPlans",
    countKey: "emergencyPlans",
  },
  {
    table: tables.reproductionRecordsTable,
    dataKey: "reproductionRecords",
    countKey: "reproductionRecords",
  },
  {
    table: tables.migrationBatchesTable,
    dataKey: "migrationBatches",
    countKey: "migrationBatches",
  },
  { table: tables.shipmentsTable, dataKey: "shipments", countKey: "shipments", since: 7 },
  { table: tables.insuranceClaimsTable, dataKey: "insuranceClaims", countKey: "insuranceClaims", since: 7 },
  { table: tables.insuranceClaimObjectsTable, dataKey: "insuranceClaimObjects", countKey: "insuranceClaimObjects", since: 7 },
] as const;
