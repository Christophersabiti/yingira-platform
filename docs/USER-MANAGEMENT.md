# Company user management

Status: implemented on branch `event-insights-dashboard` (migration `20261211120000_company_user_management.sql`).

## Problem

Staff were invited one event at a time. To get access, an usher had to open `/register`, choose a password, wait for a Supabase confirmation email, click it, sign in, and only then was the pending event invitation claimed. Every step was a place to stall: the confirmation email often landed in spam, the Admin shared a generic `/register` link by hand, and there was no single place to see everyone in the company, change a role, or move a person between events.

## Benchmark

How tools that manage shift or event staff handle the same job:

| Product                           | How people join                                                                | Role set when                     | Scope of access                                         | What we take from it                                             |
| --------------------------------- | ------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------- |
| Slack                             | Personal invite link by email, or a shareable link; set name + password, in    | At invite; changeable any time    | Workspace, then channels                                | One link takes you from invite to signed-in. No second email     |
| Notion / Linear                   | Email invite → click → account created, already in the workspace               | At invite                         | Workspace, then teams/pages                             | Clicking the invite proves the email, so no extra confirmation   |
| Google Workspace / Microsoft 365  | Admin creates the user; user sets password on first sign-in                    | At creation (admin roles, groups) | Org units / groups                                      | Admin directory: one list of everyone, with status and role      |
| Eventbrite (organization roles)   | Invite teammate by email to the organization                                   | At invite (custom roles)          | Organization; permissions can be limited to some events | Company account with role + event-level restriction              |
| Deputy / When I Work / Connecteam | Invite by SMS or email; employee opens link, sets PIN or password on the phone | At invite (employee/supervisor)   | Locations / schedules they are assigned to              | Invite links that work over SMS/WhatsApp; phone-first onboarding |

Common pattern, and what we built:

1. **One company, one directory.** Admins see every user, pending invite, role and event assignment in one place (`/team`).
2. **Role and events chosen at invite time.** The person arrives already assigned. There is no assignment-pending screen.
3. **A personal, single-use, expiring invite link.** The link is bound to one email, valid for 7 days, and can be copied into WhatsApp/SMS or email. Opening it and choosing a password creates the account already confirmed and signs the person in. Activation becomes one step: from link to scanner in under a minute.
4. **Roles can change at any time.** Usher ↔ supervisor ↔ admin from the directory. A change applies on the person's next action; any open shift is ended so the new role takes effect.
5. **Access is scoped to assigned events.** Ushers and supervisors only see the events they are assigned to; admins see the whole company.
6. **Deactivate, don't delete.** Deactivating removes all event access at once and keeps the audit history. Reactivating restores the same event assignments.

## Roles

| Role       | Sees                 | Can do                                               |
| ---------- | -------------------- | ---------------------------------------------------- |
| Admin      | All company events   | Everything, including user management                |
| Supervisor | Assigned events only | Supervisor overview and gate work at assigned events |
| Usher      | Assigned events only | Scanning and admission at assigned gate              |

Event isolation is enforced in the database (`yingira_command` requires an active `team` row for the event, or company admin membership). The UI hides nothing that the server would otherwise return.

## Data model

- `organization_staff(organization_id, user_id, role, active, suspended_event_ids)`: company-level roster for non-admins. Role is the company role, kept in step with all the person's `team` rows.
- `organization_members`: company admins (unchanged).
- `team(event_id, user_id, gate_id, role, active)`: per-event access (unchanged). Assigning an event from `/team` uses that event's first gate; gates can still be changed per event.
- `member_invites`: pending company invites with a SHA-256 digest of the link token (the token itself is never stored), role, events, expiry, and accepted/revoked timestamps.
- `profiles.full_name`: display name captured at activation.

All writes go through `public.yingira_people` (authenticated, admins only) and `public.yingira_invite` (service role only, used by the `/join` page). Every change is written to `audit`.

## Safety rules

- An admin cannot demote or deactivate themselves, and a company always keeps at least one active admin.
- Invite links are single-use, expire after 7 days, and are rotated by "New link" (the old link stops working).
- An invite can only be accepted for the invited email. If that email already has an account, the person signs in and the invite is applied to that account instead of creating a new one.
- Existing per-event invitations (`staff_invitations`) keep working.
