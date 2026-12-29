import { ShieldAlert, Scale, Server, Building2, Mail, Globe } from "lucide-react";
import { Page, PageHeader, Panel } from "@/components/kit";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

export default function LegalPage() {
  const { t } = useAppRuntime();
  return (
    <Page>
      <PageHeader
        eyebrow={t("legEyebrow")}
        title={t("legTitle")}
        desc={t("legDesc")}
      />

      <p className="mb-4 text-sm text-muted-foreground">{say("The English text of the licence and legal terms is the authoritative version. Translations elsewhere in the application are for information only.")}</p>

      <div className="mb-6 rounded border border-destructive/40 bg-destructive/5 p-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div className="space-y-1.5 text-sm">
            <div className="font-semibold text-destructive">
              STRICT AS-IS DELIVERY &amp; COMPLETE EXCLUSION OF LIABILITY
            </div>
            <p className="text-foreground/90 leading-relaxed">
              Mondoir Collection Manager is delivered strictly on an <strong>AS-IS</strong> and <strong>AS-AVAILABLE</strong> basis by <strong>Mondoir LLC FZ</strong> (Meydan Freezone, Dubai, United Arab Emirates). The licensee assumes <strong>100% sole and exclusive responsibility</strong> for installation, server administration, security, backups, data integrity, valuations, tax reporting, and regulatory compliance. Mondoir LLC FZ accepts zero responsibility and zero liability for any loss, damage, downtime, or claim of any kind.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <Panel title="1. No Warranties (AS-IS / AS-AVAILABLE)">
            <div className="p-6 space-y-3 text-sm leading-relaxed text-foreground/85">
              <p>
                To the maximum extent permitted by applicable law, Mondoir LLC FZ expressly disclaims all warranties, representations, and conditions of any kind, whether express, implied, statutory, or otherwise, including without limitation any implied warranties of merchantability, fitness for a particular purpose, title, quiet enjoyment, accuracy, completeness, or non-infringement.
              </p>
              <p>
                Mondoir LLC FZ does not warrant that the software will operate uninterrupted, error-free, vulnerability-free, or compatible with any specific hardware, operating system, browser, or third-party service, nor that any defects will be corrected.
              </p>
            </div>
          </Panel>

          <Panel title="2. Full Licensee Responsibility">
            <div className="p-6 space-y-3 text-sm leading-relaxed text-foreground/85">
              <p>
                Because Mondoir Collection Manager is a self-hosted on-premise software package deployed exclusively within the licensee's own infrastructure, the licensee assumes full, sole, and unconditional responsibility for:
              </p>
              <ul className="list-disc space-y-1.5 ps-5">
                <li><strong>Infrastructure &amp; Hosting:</strong> Provisioning, operating, patching, securing, and maintaining all physical servers, virtual machines, Docker hosts, PostgreSQL databases, storage volumes, firewalls, TLS certificates, and network access.</li>
                <li><strong>Backups &amp; Disaster Recovery:</strong> Configuring, testing, and verifying local and off-site backups, safeguarding AES-256 encryption passphrases, and executing restoration procedures. Loss of encryption passphrases or backups is solely the licensee's responsibility.</li>
                <li><strong>Security &amp; Access Control:</strong> Managing user accounts, staff permissions, API keys, credentials, physical server security, and protection against unauthorized access, ransomware, or cyber incidents.</li>
                <li><strong>Cataloguing, Valuation &amp; Institutional Policies:</strong> Verifying the accuracy of all artwork records, provenance, condition reports, loan contracts, insurance valuations, VAT or other tax calculations, and any institutional accreditation or documentation requirements. Software outputs do not constitute legal, tax, insurance, or certified art appraisal advice.</li>
              </ul>
            </div>
          </Panel>

          <Panel title="3. Zero Liability & Limitation of Damages">
            <div className="p-6 space-y-3 text-sm leading-relaxed text-foreground/85">
              <p>
                Under no circumstances and under no legal theory (whether in contract, tort, negligence, strict liability, or otherwise) shall Mondoir LLC FZ, its founder, shareholders, directors, officers, employees, affiliates, or contractors be liable to the licensee or any third party for any direct, indirect, incidental, consequential, special, exemplary, or punitive damages, including without limitation:
              </p>
              <ul className="list-disc space-y-1.5 ps-5">
                <li>Loss, corruption, disclosure, or unauthorized alteration of collection data, imagery, PDFs, or audit records;</li>
                <li>Server downtime, operational interruption, failed upgrades, or hardware incompatibility;</li>
                <li>Insurance claim disputes, under-insurance, misvaluation, customs or loan errors, or regulatory penalties;</li>
                <li>Loss of revenue, profits, goodwill, or institutional reputation, even if advised of the possibility of such damages.</li>
              </ul>
            </div>
          </Panel>

          <Panel title="4. Indemnification & Self-Hosted Data Custody">
            <div className="p-6 space-y-3 text-sm leading-relaxed text-foreground/85">
              <p>
                <strong>Indemnification:</strong> The licensee agrees to defend, indemnify, and hold harmless Mondoir LLC FZ and its officers, directors, employees, and agents from and against all claims, liabilities, damages, losses, regulatory fines, and legal costs arising from the licensee's installation, configuration, operation, modification, or use of the software or any data stored within it.
              </p>
              <p>
                <strong>Zero Cloud Custody:</strong> Mondoir LLC FZ does not host, access, inspect, monitor, or store any collection data. All records remain strictly under the licensee's exclusive custody and control.
              </p>
              <p>
                <strong>Governing Law &amp; Jurisdiction:</strong> These terms are governed by and construed in accordance with the laws of the United Arab Emirates. Any dispute arising out of or relating to the software or these terms shall be subject to the exclusive jurisdiction of the competent courts of Dubai, United Arab Emirates.
              </p>
            </div>
          </Panel>
        </div>

        <div className="space-y-5 self-start">
          <Panel title="Publisher Entity">
            <div className="p-6 space-y-3.5 text-sm">
              <div className="flex items-start gap-2.5">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div>
                  <div className="font-semibold">Mondoir LLC FZ</div>
                  <div className="text-xs text-muted-foreground">Meydan Freezone, Dubai, United Arab Emirates (Est. 2023)</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 text-xs">
                <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                <a href="https://mondoir.com" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-accent">
                  https://mondoir.com
                </a>
              </div>
              <div className="flex items-center gap-2.5 text-xs">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <a href="mailto:gm@mondoir.com" className="underline underline-offset-4 hover:text-accent">
                  gm@mondoir.com
                </a>
              </div>
            </div>
          </Panel>

          <Panel title="Elastic License 2.0 (ELv2) Summary">
            <div className="p-6 space-y-2.5 text-xs leading-relaxed text-muted-foreground">
              <div className="flex items-start gap-2">
                <Scale className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <span>Free and source-available for internal non-commercial and commercial self-hosted use with no license-imposed quotas on users or objects. Capacity depends on hardware and validation limits.</span>
              </div>
              <div className="flex items-start gap-2">
                <Server className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <span>100% on-premise execution. You may not offer the software to third parties as a hosted or managed service or remove license notices.</span>
              </div>
              <p>No license key, activation, registration or payment is required. The LICENSE file distributed with the software is the governing text.</p>
              <p>Report security problems privately to <a href="mailto:gm@mondoir.com" className="underline underline-offset-4">gm@mondoir.com</a>, not in a public issue. Never send live passwords or collection data.</p>
            </div>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
