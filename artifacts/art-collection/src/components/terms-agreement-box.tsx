import { ShieldCheck } from "lucide-react";

export interface TermsAgreementBoxProps {
  accepted: boolean;
  onAcceptedChange: (accepted: boolean) => void;
  id?: string;
}

export function TermsAgreementBox({
  accepted,
  onAcceptedChange,
  id = "accept-elv2-terms",
}: TermsAgreementBoxProps) {
  return (
    <div
      className="rounded-md border border-border bg-muted/35 p-4 space-y-3"
      data-testid="box-terms-agreement"
    >
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
          <div className="font-medium text-foreground">
            Free Self-Hosted Edition (Elastic License 2.0 · No License Key Required)
          </div>
          <p>
            Mondoir Collection Manager is free to install and use on your own infrastructure with no license-imposed quotas on users,
            objects, and storage locations for internal non-commercial and commercial use. Hardware and validation limits apply. You may not offer the
            software to third parties as a hosted or managed SaaS service or remove copyright/license notices.
          </p>
          <p>
            Delivered strictly <strong>AS-IS</strong> by Mondoir LLC FZ with zero warranty and zero liability. You
            assume full responsibility for server administration, security, backups, and compliance.
          </p>
        </div>
      </div>

      <label
        htmlFor={id}
        className="flex cursor-pointer items-start gap-2.5 rounded border border-border bg-card px-3 py-2.5 text-xs font-medium text-foreground"
      >
        <input
          id={id}
          type="checkbox"
          checked={accepted}
          onChange={(e) => onAcceptedChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          data-testid="checkbox-accept-terms"
        />
        <span>
          I understand this software is free to self-host under the Elastic License 2.0 (ELv2) and I agree to the
          Terms &amp; Disclaimer.
        </span>
      </label>
    </div>
  );
}
