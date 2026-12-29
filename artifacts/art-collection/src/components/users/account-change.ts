import type { NewUser } from "./add-user-form";
import type { UserRole } from "./roles";

export interface Account {
  id: number;
  email: string;
  fullName: string;
  role: string;
  securityRevision: number;
}

/** A sensitive change waiting for confirmation. Nothing is sent before that. */
export type AccountChange =
  | { kind: "role"; account: Account; role: UserRole }
  | { kind: "suspend" | "activate" | "reset" | "remove"; account: Account }
  | { kind: "grant"; user: NewUser; clear: () => void };
