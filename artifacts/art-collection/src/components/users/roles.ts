export const USER_ROLES = [
  { value: "super_admin", descKey: "usrRoleDescSuperAdmin" },
  { value: "registrar", descKey: "usrRoleDescRegistrar" },
  { value: "curator", descKey: "usrRoleDescCurator" },
  { value: "conservator", descKey: "usrRoleDescConservator" },
  { value: "viewer", descKey: "usrRoleDescViewer" },
] as const;

export type UserRole = (typeof USER_ROLES)[number]["value"];
