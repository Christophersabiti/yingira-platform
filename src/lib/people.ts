import { z } from 'zod';
const uuid = z.string().uuid();
export const memberRoles = ['admin', 'supervisor', 'usher'] as const;
export type MemberRole = (typeof memberRoles)[number];
export const roleLabels: Record<MemberRole, string> = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  usher: 'Usher',
};
export const roleHelp: Record<MemberRole, string> = {
  admin: 'Manages every event and the team',
  supervisor: 'Oversees the gates at assigned events',
  usher: 'Scans guests at assigned events',
};
const base = { organizationId: uuid };
const eventIds = z.array(uuid).max(200);
export const peopleSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), ...base }),
  z.object({
    action: z.literal('invite'),
    ...base,
    email: z.string().trim().toLowerCase().email().max(254),
    name: z.string().trim().max(120).optional(),
    role: z.enum(memberRoles),
    eventIds,
  }),
  z.object({
    action: z.enum(['resend_invite', 'revoke_invite']),
    ...base,
    inviteId: uuid,
  }),
  z.object({
    action: z.literal('set_role'),
    ...base,
    userId: uuid,
    role: z.enum(memberRoles),
  }),
  z.object({
    action: z.literal('set_events'),
    ...base,
    userId: uuid,
    eventIds,
  }),
  z.object({
    action: z.literal('set_active'),
    ...base,
    userId: uuid,
    active: z.boolean(),
  }),
]);
export type PeopleCommand = z.infer<typeof peopleSchema>;
export type EventRef = { id: string; title: string };
export type Person = {
  user_id: string;
  email: string;
  name: string | null;
  role: MemberRole;
  active: boolean;
  on_shift: boolean;
  events: EventRef[];
};
export type PendingInvite = {
  id: string;
  email: string;
  name: string | null;
  role: MemberRole;
  created_at: string;
  expires_at: string;
  expired: boolean;
  events: EventRef[];
};
export type Directory = {
  organization: { id: string; name: string };
  me: string;
  events: (EventRef & { starts_at: string; status: string })[];
  people: Person[];
  invites: PendingInvite[];
};
export type InvitePreview = {
  email: string;
  name: string | null;
  role: MemberRole;
  organization: string;
  events: string[];
  account: 'none' | 'unconfirmed' | 'confirmed';
  userId: string | null;
};
/** Message to paste into WhatsApp, SMS or email alongside the link. */
export function inviteMessage(
  organization: string,
  role: MemberRole,
  link: string,
) {
  return `You've been invited to join ${organization} on Yingira as ${roleLabels[role].toLowerCase()}. Open this link to set your password and get started (valid for 7 days): ${link}`;
}
