/**
 * What a member may do. Owners and admins can do everything; staff get what the business allows in
 * Settings → Team (`settings.staff`). Checked on the server in every action, not only hidden in the UI.
 */
import { resolveSettings, type OrgSettings, type StaffPermissions } from "@/lib/settings";
import type { Membership } from "@/lib/types";
import { UserError } from "@/lib/errors";

export type Permission = keyof StaffPermissions;

export const PERMISSIONS: Array<{ key: Permission; label: string; hint: string }> = [
  { key: "allLeads", label: "See every lead", hint: "Off: only leads assigned to them, plus new leads nobody has taken yet" },
  { key: "reports", label: "Open Reports and see revenue", hint: "Business-wide numbers and money totals, like booked value and value won" },
  { key: "closeLeads", label: "Mark leads booked or lost", hint: "Also recording a customer's yes or no on a quote" },
  { key: "editCustomers", label: "Edit customer records", hint: "Name, phone, email, address and notes" },
  { key: "deleteLeads", label: "Delete leads", hint: "Gone for good, with the whole conversation" },
];

export type Perms = Record<Permission, boolean>;

const ALL: Perms = { allLeads: true, reports: true, closeLeads: true, editCustomers: true, deleteLeads: true };

/** Everything this member may do in this business. */
export function permsFor(role: Membership["role"], settings: Partial<OrgSettings> | null | undefined): Perms {
  if (role !== "staff") return { ...ALL };
  return { ...resolveSettings(settings).staff };
}

export const PERMISSION_DENIED: Record<Permission, string> = {
  allLeads: "This lead is assigned to someone else.",
  reports: "Your business hasn't given staff access to reports.",
  closeLeads: "Only owners and admins can mark leads booked or lost here.",
  editCustomers: "Only owners and admins can edit customer records here.",
  deleteLeads: "Only owners and admins can delete leads here.",
};

/** Throws a friendly error when the member lacks the permission. */
export function assertCan(perms: Perms, p: Permission) {
  if (!perms[p]) throw new UserError(PERMISSION_DENIED[p]);
}

/** Whether a member who can't see every lead may still see this one. */
export function canSeeLead(perms: Perms, userId: string, lead: { assigned_to: string | null }) {
  return perms.allLeads || lead.assigned_to === null || lead.assigned_to === userId;
}

/** PostgREST `or` filter for the leads a limited member can see, or null when they see all. */
export function leadScope(perms: Perms, userId: string): string | null {
  return perms.allLeads ? null : `assigned_to.is.null,assigned_to.eq.${userId}`;
}
