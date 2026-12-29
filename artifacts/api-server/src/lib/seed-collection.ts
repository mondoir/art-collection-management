import {count,eq} from "drizzle-orm";
import {db,
  locationsTable,
  artworksTable,
  movementsTable,
  entryExitsTable,
  conditionReportsTable,
  loansTable,
  valuationsTable,
  auditLogsTable,
} from "@workspace/db";
import {logger} from './logger';
export async function seedCollection(){
    // 4. Seed collection data if locations empty
    const [{ value: existingLocations }] = await db
      .select({ value: count() })
      .from(locationsTable);

    if (existingLocations > 0) {
      // Ensure existing seeded artworks have web publishing fields populated for demo
      const existingArtworks = await db.select().from(artworksTable);
      for (const art of existingArtworks) {
        if (!art.publicSlug) {
          const slug = art.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
          await db
            .update(artworksTable)
            .set({
              isPublished: false,
              publicSlug: slug,
              rightsStatement: "In Copyright - Educational and Research Use Permitted",
              publicCaption: art.briefDescription,
            })
            .where(eq(artworksTable.id, art.id));
        }
      }
      return;
    }

    logger.info("Seeding initial collection dataset");

    const insertedLocations = await db
      .insert(locationsTable)
      .values([
        {
          code: "GAL-A1",
          name: "Main Pavilion Gallery A1",
          locationType: "gallery",
          building: "North Pavilion",
          floor: "Ground Floor",
          room: "Gallery A1",
          storageUnit: "East Wall Bay 01",
          temperatureTargetC: 21.0,
          humidityTargetPct: 50.0,
          securityTier: "tier_1_high_security",
          notes: "Museum-grade LED lighting capped at 150 lux for light-sensitive works.",
        },
        {
          code: "VLT-B2",
          name: "Climate Vault B2 (Paintings & Works on Paper)",
          locationType: "storage_vault",
          building: "Central Archive Annex",
          floor: "Basement 2",
          room: "Vault B2",
          storageUnit: "Sliding Rack R-04",
          temperatureTargetC: 19.5,
          humidityTargetPct: 48.0,
          securityTier: "tier_1_high_security",
          notes: "Dual-key biometric access, positive pressure filtration.",
        },
        {
          code: "LAB-C1",
          name: "Conservation Studio C1",
          locationType: "conservation_lab",
          building: "Central Archive Annex",
          floor: "Level 1",
          room: "Studio C1",
          storageUnit: "Examination Bench 02",
          temperatureTargetC: 20.5,
          humidityTargetPct: 50.0,
          securityTier: "tier_2_restricted",
          notes: "Equipped for surface microscopy, XRF pigment analysis, and consolidation.",
        },
        {
          code: "EXT-LOAN",
          name: "External Borrowing Institution (Active Loan)",
          locationType: "external_loan",
          building: "Off-Site Facility",
          floor: null,
          room: "Exhibition Gallery",
          storageUnit: null,
          temperatureTargetC: 21.0,
          humidityTargetPct: 50.0,
          securityTier: "tier_1_high_security",
          notes: "Tracked under signed Loans Out agreements.",
        },
      ])
      .returning();

    const galA1 = insertedLocations[0]!;
    const vltB2 = insertedLocations[1]!;
    const labC1 = insertedLocations[2]!;
    const extLoan = insertedLocations[3]!;

    const insertedArtworks = await db
      .insert(artworksTable)
      .values([
        {
          accessionNumber: "2024.001.1",
          objectNumber: "2024.001.1",
          numberType: "accession",
          collectionType: "permanent_collection",
          title: "Nocturne Over Liwa",
          artistMaker: "Salma Okafor",
          creationDate: "2023",
          periodCulture: "Contemporary",
          classification: "Painting",
          mediumMaterials: "Oil, natural desert ochre pigment, and 24k gold leaf on Belgian linen",
          dimensions: "180 x 240 x 4.5 cm (unframed)",
          weightKg: 14.2,
          inscriptionsMarks: "Signed and dated in Arabic and English on verso upper right",
          briefDescription: "Large-scale abstract oil composition evoking desert horizon lines at dusk with layered ochre and ultramarine glazes.",
          curatorialNotes: "Acquired directly from the artist studio following the Contemporary Survey.",
          provenance: "Artist studio (2023); acquired by Example Collection Foundation (2024).",
          creditLine: "Permanent Collection, Example Foundation",
          acquisitionMethod: "purchase",
          acquisitionDate: "2024-03-14",
          acquisitionSource: "Salma Okafor Studio",
          legalStatus: "permanent_collection",
          status: "on_display",
          conditionGrade: "excellent",
          normalLocationId: vltB2.id,
          currentLocationId: galA1.id,
          valuationAed: "485000.00",
          valuationCurrency: "USD",
          insurancePolicyRef: "FINART-2026-0194",
          imageUrl: "/artworks/desert-nocturne.jpg",
          lastInventoryDate: "2026-11-15",
          inventoryVerified: true,
          isPublished: false,
          publicSlug: "nocturne-over-liwa",
          rightsStatement: "In Copyright - Educational and Research Use Permitted",
          publicCaption: "Oil, natural desert ochre pigment, and 24k gold leaf on linen (2023).",
        },
        {
          accessionNumber: "2024.018.1",
          objectNumber: "2024.018.1",
          numberType: "accession",
          collectionType: "permanent_collection",
          title: "Dune Vessel IV",
          artistMaker: "Tomas Moreau",
          creationDate: "2022",
          periodCulture: "Contemporary Sculpture",
          classification: "Sculpture",
          mediumMaterials: "Lost-wax cast bronze with controlled verdigris patina on honed limestone plinth",
          dimensions: "78 x 44 x 44 cm",
          weightKg: 38.5,
          inscriptionsMarks: "Foundry stamp and edition 1/3 incised at lower rim",
          briefDescription: "Organic sculptural vessel cast in solid bronze with wind-carved flutes and mineral green patina.",
          curatorialNotes: "Requires two-person handling with nitrile gloves; do not lift by rim.",
          provenance: "Commissioned by Example Collection Foundation, Harbour Foundry (2022).",
          creditLine: "Commissioned by Example Collection Foundation, 2022",
          acquisitionMethod: "commission",
          acquisitionDate: "2024-06-22",
          acquisitionSource: "Atelier Moreau",
          legalStatus: "permanent_collection",
          status: "on_display",
          conditionGrade: "good",
          normalLocationId: galA1.id,
          currentLocationId: galA1.id,
          valuationAed: "320000.00",
          valuationCurrency: "USD",
          insurancePolicyRef: "FINART-2026-0194",
          imageUrl: "/artworks/bronze-vessel.jpg",
          lastInventoryDate: "2026-11-15",
          inventoryVerified: true,
          isPublished: false,
          publicSlug: "dune-vessel-iv",
          rightsStatement: "CC BY-NC 4.0",
          publicCaption: "Lost-wax cast bronze vessel with mineral verdigris patina (2022).",
        },
        {
          accessionNumber: "2025.004.1",
          objectNumber: "2025.004.1",
          numberType: "accession",
          collectionType: "permanent_collection",
          title: "Geometric Star Charger",
          artistMaker: "Unknown Master Potter (Kashan Tradition)",
          creationDate: "c. 1680",
          periodCulture: "Maritime Trade Ceramic",
          classification: "Ceramics",
          mediumMaterials: "Fritware with underglaze cobalt blue, turquoise, and metallic luster glaze",
          dimensions: "Diameter 41.2 cm, Depth 7.8 cm",
          weightKg: 2.9,
          inscriptionsMarks: "Old paper inventory label on base reading 'DXB-1978-44'",
          briefDescription: "Circular glazed ceramic charger with twelve-pointed radial star motif in cobalt and turquoise.",
          curatorialNotes: "Currently undergoing gentle surface desalination and hairline stabilization in Conservation Studio C1.",
          provenance: "Private family collection (1978-2025); gifted to Example Collection Foundation (2025).",
          creditLine: "Gift of the Santos Family Estate, 2025",
          acquisitionMethod: "gift",
          acquisitionDate: "2025-02-10",
          acquisitionSource: "Estate of Rafael Santos",
          legalStatus: "permanent_collection",
          status: "in_conservation",
          conditionGrade: "fair",
          normalLocationId: vltB2.id,
          currentLocationId: labC1.id,
          valuationAed: "640000.00",
          valuationCurrency: "USD",
          insurancePolicyRef: "FINART-2026-0194",
          imageUrl: "/artworks/ceramic-charger.jpg",
          lastInventoryDate: "2026-10-28",
          inventoryVerified: true,
          isPublished: false,
          publicSlug: "geometric-star-charger",
          rightsStatement: "CC0 1.0 Public Domain",
          publicCaption: "Safavid-era glazed ceramic charger with radial star motif (c. 1680).",
        },
        {
          accessionNumber: "2025.012.1",
          objectNumber: "2025.012.1",
          numberType: "accession",
          collectionType: "permanent_collection",
          title: "Wind Tower Shadows",
          artistMaker: "Nadia Khoury",
          creationDate: "1994 (printed 2024)",
          periodCulture: "Modern Architectural Photography",
          classification: "Photography",
          mediumMaterials: "Archival silver gelatin print on baryta fiber paper, museum walnut frame",
          dimensions: "110 x 145 cm (framed)",
          weightKg: 9.4,
          inscriptionsMarks: "Blind stamp bottom left; pencil edition 2/5 verso",
          briefDescription: "Monochrome architectural study of traditional coral-stone wind towers and courtyard shadows.",
          curatorialNotes: "Currently on approved institutional loan to Riverside Design Biennial.",
          provenance: "Purchased from Northlight Photographic Archive (2025).",
          creditLine: "Example Collection Foundation Permanent Collection",
          acquisitionMethod: "purchase",
          acquisitionDate: "2025-09-05",
          acquisitionSource: "Northlight Photographic Archive",
          legalStatus: "permanent_collection",
          status: "on_loan_out",
          conditionGrade: "excellent",
          normalLocationId: vltB2.id,
          currentLocationId: extLoan.id,
          valuationAed: "145000.00",
          valuationCurrency: "USD",
          insurancePolicyRef: "FINART-2026-0194",
          imageUrl: "/artworks/wind-towers-photo.jpg",
          lastInventoryDate: "2026-09-30",
          inventoryVerified: true,
          isPublished: false,
          publicSlug: "barjeel-shadows-al-fahidi",
          rightsStatement: "In Copyright - Artist Estate",
          publicCaption: "Archival silver gelatin architectural photograph of old town wind towers.",
        },
      ])
      .returning();

    const art1 = insertedArtworks[0]!;
    const art2 = insertedArtworks[1]!;
    const art3 = insertedArtworks[2]!;
    const art4 = insertedArtworks[3]!;

    await db.insert(movementsTable).values([
      {
        artworkId: art1.id,
        fromLocationId: vltB2.id,
        toLocationId: galA1.id,
        movedAt: "2026-10-01",
        reason: "Installation for Autumn Permanent Collection Rotation",
        authorizedBy: "Dr. Maria Keller",
        handlerName: "Kareem Haddad",
        plannedReturnDate: "2027-04-01",
        notes: "Condition checked prior to hanging; cleats verified.",
      },
      {
        artworkId: art3.id,
        fromLocationId: vltB2.id,
        toLocationId: labC1.id,
        movedAt: "2026-11-04",
        reason: "Scheduled hairline glaze stabilization and microscopy",
        authorizedBy: "Elena Vance",
        handlerName: "Kareem Haddad",
        plannedReturnDate: "2027-01-15",
        notes: "Transported in custom Ethafoam-lined archival tray.",
      },
      {
        artworkId: art4.id,
        fromLocationId: vltB2.id,
        toLocationId: extLoan.id,
        movedAt: "2026-11-20",
        reason: "Outbound Loan LOUT-2026-009 to Riverside Design Pavilion",
        authorizedBy: "Hana Novak",
        handlerName: "Fine Art Logistics Co.",
        plannedReturnDate: "2027-02-28",
        notes: "Accompanied by institutional courier; nail-to-nail insurance certificate filed.",
      },
    ]);

    await db.insert(entryExitsTable).values([
      {
        recordType: "entry",
        referenceNumber: "ENT-2025-004",
        artworkId: art3.id,
        objectSummary: "17th-century cobalt glazed ceramic charger (Estate Gift)",
        counterpartyName: "Estate of Rafael Santos",
        counterpartyContact: "legal@estate.example.org",
        reason: "Gift / Formal Acquisition Assessment",
        recordedDate: "2025-01-28",
        returnDate: null,
        authorizedBy: "Hana Novak",
        status: "accessioned",
        notes: "Signed Entry Receipt issued; title transferred on 2025-02-10.",
      },
      {
        recordType: "exit",
        referenceNumber: "EXT-2026-009",
        artworkId: art4.id,
        objectSummary: "Wind Tower Shadows (Framed silver gelatin print)",
        counterpartyName: "Riverside Design Pavilion",
        counterpartyContact: "registrar@pavilion.example.org",
        reason: "Approved Institutional Loan Out",
        recordedDate: "2026-11-20",
        returnDate: "2027-02-28",
        authorizedBy: "Hana Novak",
        status: "dispatched",
        notes: "Crated in museum climate crate CR-114; condition report countersigned.",
      },
    ]);

    await db.insert(conditionReportsTable).values([
      {
        artworkId: art1.id,
        inspectionDate: "2026-10-01",
        inspectorName: "Elena Vance",
        conditionGrade: "excellent",
        summary: "Paint film stable; gold leaf adhesion intact; canvas tension optimal.",
        structuralNotes: "Keyed cedar stretcher sound with no planar distortion.",
        surfaceNotes: "No craquelure, blooming, or dust accumulation observed under raking light.",
        environmentalNotes: "Maintain 20-22 C and 45-55% RH; max 150 lux.",
        treatmentRecommended: false,
        treatmentStatus: "none",
        nextCheckDue: "2027-04-01",
        priority: "routine",
      },
      {
        artworkId: art3.id,
        inspectionDate: "2026-11-05",
        inspectorName: "Elena Vance",
        conditionGrade: "fair",
        summary: "Stable historical rim hairline (4.2 cm) and minor salt efflorescence on unglazed foot ring.",
        structuralNotes: "Fritware body intact; previous old restoration stable.",
        surfaceNotes: "Cobalt and luster glaze bright; localized micro-crazing near rim.",
        environmentalNotes: "Strict 45-50% RH required to prevent salt cycling.",
        treatmentRecommended: true,
        treatmentStatus: "in_progress",
        nextCheckDue: "2027-01-10",
        priority: "high",
      },
    ]);

    await db.insert(loansTable).values([
      {
        loanNumber: "LOUT-2026-009",
        loanType: "loan_out",
        artworkId: art4.id,
        institutionName: "Riverside Design Pavilion",
        contactName: "Omar Faber",
        contactEmail: "registrar@pavilion.example.org",
        exhibitionTitle: "Architecture of Light: Urban Memory",
        startDate: "2026-11-20",
        endDate: "2027-02-28",
        status: "active",
        insuranceValueAed: "160000.00",
        currency: "USD",
        courierRequired: true,
        specialConditions: "UV-filtered glazing mandatory; maximum 50 lux exposure for photographic print.",
        notes: "Facility report approved by Conservation on 2026-10-12.",
      },
      {
        loanNumber: "LOUT-2026-010",
        loanType: "loan_out",
        artworkId: art2.id,
        institutionName: "Contemporary Partner Art Museum",
        contactName: "Lena Moreau",
        contactEmail: "loans@museum-partner.example.org",
        exhibitionTitle: "Material Geographies 2027",
        startDate: "2027-01-15",
        endDate: "2027-05-30",
        status: "approved",
        insuranceValueAed: "350000.00",
        currency: "USD",
        courierRequired: true,
        specialConditions: "Dedicated seismic-damped plinth required.",
        notes: "Reciprocal institutional outward loan agreement countersigned.",
      },
    ]);

    await db.insert(valuationsTable).values([
      {
        artworkId: art1.id,
        valuationType: "insurance",
        amountAed: "485000.00",
        currency: "USD",
        valuerName: "Felix Duarte, MRICS",
        valuerOrganization: "Meridian Fine Art Appraisals",
        valuationDate: "2026-04-12",
        renewalDueDate: "2028-04-12",
        vatTreatment: "Tax noted for replacement market basis; institutional permanent collection asset",
        notes: "Nail-to-nail fine art all-risk insurance schedule basis.",
      },
      {
        artworkId: art3.id,
        valuationType: "market_appraisal",
        amountAed: "640000.00",
        currency: "USD",
        valuerName: "Dr. Claire Beaumont",
        valuerOrganization: "Crescent Decorative Art Valuations",
        valuationDate: "2026-02-18",
        renewalDueDate: "2028-02-18",
        vatTreatment: "Exempt institutional cultural gift valuation",
        notes: "Comparable public auction records 2024-2025.",
      },
      {
        artworkId: art2.id,
        valuationType: "insurance",
        amountAed: "320000.00",
        currency: "USD",
        valuerName: "Felix Duarte, MRICS",
        valuerOrganization: "Meridian Fine Art Appraisals",
        valuationDate: "2026-04-12",
        renewalDueDate: "2028-04-12",
        vatTreatment: "Standard-rate replacement valuation",
        notes: "Includes bronze foundry replacement and patination cost.",
      },
    ]);

    await db.insert(auditLogsTable).values([
      {
        procedure: "Acquisition & Accessioning",
        action: "CREATE",
        entityType: "artwork",
        entityId: art1.id,
        summary: "Accessioned 2024.001.1 (Nocturne Over Liwa) into Permanent Collection.",
        actorName: "Hana Novak",
        actorEmail: "registrar@mondoir.com",
        actorRole: "registrar",
        ipAddress: "127.0.0.1",
      },
      {
        procedure: "Location & Movement Control",
        action: "MOVE",
        entityType: "artwork",
        entityId: art3.id,
        summary: "Moved 2025.004.1 from Climate Vault B2 to Conservation Studio C1.",
        actorName: "Elena Vance",
        actorEmail: "conservator@mondoir.com",
        actorRole: "conservator",
        ipAddress: "127.0.0.1",
      },
      {
        procedure: "Loans Out",
        action: "DISPATCH",
        entityType: "loan",
        entityId: 1,
        summary: "Dispatched LOUT-2026-009 (2025.012.1) to Riverside Design Pavilion.",
        actorName: "Hana Novak",
        actorEmail: "registrar@mondoir.com",
        actorRole: "registrar",
        ipAddress: "127.0.0.1",
      },
    ]);

    logger.info("Seeded initial collection dataset successfully");
}
