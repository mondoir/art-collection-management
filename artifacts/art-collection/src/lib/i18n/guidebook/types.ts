export type GuideRole = "super_admin" | "registrar" | "curator" | "conservator" | "viewer";

export interface GuideRoleDescription {
  role: GuideRole;
  summary: string;
  responsibilities: string[];
}

export interface GuideWorkflow {
  id: string;
  title: string;
  roles: GuideRole[];
  steps: string[];
  approvalChain: string;
}

export interface GuidePageEntry {
  id: string;
  route: string;
  code: string;
  menuName: string;
  roles: GuideRole[];
  adminOnly?: boolean;
  summary: string;
  whatIsHere: string[];
  formsAndElements: string[];
  approvalsAndRules?: string;
}

export interface GuideHowTo {
  id: string;
  title: string;
  roles: GuideRole[];
  adminOnly?: boolean;
  steps: string[];
}

export interface GuidebookContent {
  roles: GuideRoleDescription[];
  workflows: GuideWorkflow[];
  pages: GuidePageEntry[];
  howTos: GuideHowTo[];
  permissionLabels: {
    canMutateCatalogue: string;
    canLogCondition: string;
    canManageLoans: string;
    canViewValuations: string;
    canViewAuditLogs: string;
    canManageUsers: string;
    canManageSettings: string;
    canManageApiKeys: string;
  };
}
