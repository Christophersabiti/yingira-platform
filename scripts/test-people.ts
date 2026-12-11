import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (
  url !== 'http://127.0.0.1:56321' ||
  !process.env.DATABASE_URL?.includes('127.0.0.1:56322')
)
  throw Error('People tests require the local Yingira stack');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const service = createClient(url, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false },
});
const password = randomBytes(24).toString('base64url');
const run = randomUUID().slice(0, 8);
let passed = 0;
const pass = (s: string) => {
  passed++;
  console.log('✓ ' + s);
};
const email = (label: string) => `${label}-${run}@yingira.test`;
async function account(label: string) {
  const { data, error } = await service.auth.admin.createUser({
    email: email(label),
    password,
    email_confirm: true,
  });
  assert.ifError(error);
  return data.user!.id;
}
async function login(address: string) {
  const c = createClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false },
    },
  );
  assert.ifError(
    (await c.auth.signInWithPassword({ email: address, password })).error,
  );
  return c;
}
async function cmd(c: SupabaseClient, action: string, data: object = {}) {
  const r = await c.rpc('yingira_command', { p_action: action, p_data: data });
  return r;
}
async function people(c: SupabaseClient, action: string, data: object = {}) {
  return c.rpc('yingira_people', {
    p_action: action,
    p_data: { organizationId: org, ...data },
  });
}
const invite = (action: string, data: object) =>
  service.rpc('yingira_invite', { p_action: action, p_data: data });
const token = () => {
  const t = randomBytes(32).toString('base64url');
  return { t, hash: createHash('sha256').update(t).digest('hex') };
};

// Setup: admin with a company and two events.
const adminId = await account('admin');
assert.ifError(
  (
    await service.rpc('yingira_authorize_organization_creator', {
      p_email: email('admin'),
    })
  ).error,
);
const admin = await login(email('admin'));
const created = await cmd(admin, 'create_organization', {
  name: `People ${run}`,
});
assert.ifError(created.error);
const org: string = created.data.data.id;
const ev = async (title: string) =>
  (
    await cmd(admin, 'create_event', {
      organizationId: org,
      title,
      venue: 'Hall',
      startsAt: new Date().toISOString(),
      timezone: 'Africa/Kampala',
    })
  ).data.data.id as string;
const eventA = await ev('Event A');
const eventB = await ev('Event B');

// Invite a new usher to event A.
const t1 = token();
let r = await people(admin, 'invite', {
  email: email('usher'),
  role: 'usher',
  eventIds: [eventA],
  tokenHash: t1.hash,
  name: 'Grace',
});
assert.ifError(r.error);
assert.equal(r.data.ok, true);
assert.equal(r.data.data.added, false);
pass('admin creates a company invite for a new email');
let list = (await people(admin, 'list')).data.data;
assert.equal(list.invites.length, 1);
assert.equal(list.invites[0].events[0].id, eventA);
pass('pending invite is listed with its events');

const preview = await invite('preview', { tokenHash: t1.hash });
assert.equal(preview.data.ok, true);
assert.equal(preview.data.data.account, 'none');
assert.equal(preview.data.data.role, 'usher');
pass('invite preview shows role, events and account state');

// Activation: account created already confirmed, then accepted.
const usherUser = await service.auth.admin.createUser({
  email: email('usher'),
  password,
  email_confirm: true,
});
assert.ifError(usherUser.error);
const usherId = usherUser.data.user!.id;
const wrong = await invite('accept', { tokenHash: t1.hash, userId: adminId });
assert.equal(wrong.error?.code, '42501');
pass('invite cannot be accepted by a different account');
r = await invite('accept', {
  tokenHash: t1.hash,
  userId: usherId,
  name: 'Grace N',
});
assert.equal(r.data.ok, true);
assert.equal(
  (await invite('accept', { tokenHash: t1.hash, userId: usherId })).data.code,
  'USED',
);
pass('invite is single-use');

const usher = await login(email('usher'));
let dash = (await cmd(usher, 'dashboard')).data;
assert.deepEqual(
  dash.events.map((e: { id: string }) => e.id),
  [eventA],
);
assert.equal(dash.events[0].role, 'usher');
pass('activated usher sees only the assigned event, with role set');
assert.equal(
  (await cmd(usher, 'event', { eventId: eventB })).error?.code,
  '42501',
);
pass('usher is blocked from an unassigned event');
assert.equal((await people(usher, 'list')).error?.code, '42501');
pass('non-admins cannot manage users');

// Role change.
r = await people(admin, 'set_role', { userId: usherId, role: 'supervisor' });
assert.equal(r.data.ok, true);
dash = (await cmd(usher, 'dashboard')).data;
assert.equal(dash.events[0].role, 'supervisor');
pass('usher promoted to supervisor takes effect immediately');

// Move to event B only.
r = await people(admin, 'set_events', { userId: usherId, eventIds: [eventB] });
assert.equal(r.data.ok, true);
dash = (await cmd(usher, 'dashboard')).data;
assert.deepEqual(
  dash.events.map((e: { id: string }) => e.id),
  [eventB],
);
assert.equal(
  (await cmd(usher, 'event', { eventId: eventA })).error?.code,
  '42501',
);
pass('reassigning events removes access to the old event');

// Deactivate and reactivate.
r = await people(admin, 'set_active', { userId: usherId, active: false });
assert.equal(r.data.ok, true);
assert.equal((await cmd(usher, 'dashboard')).data.events.length, 0);
pass('deactivated person loses all event access');
r = await people(admin, 'set_active', { userId: usherId, active: true });
dash = (await cmd(usher, 'dashboard')).data;
assert.deepEqual(
  dash.events.map((e: { id: string }) => e.id),
  [eventB],
);
pass('reactivation restores the previous events');

// Admin promotion / demotion and guards.
r = await people(admin, 'set_role', { userId: usherId, role: 'admin' });
dash = (await cmd(usher, 'dashboard')).data;
assert.equal(dash.events.length, 2);
assert.ok(dash.events.every((e: { is_admin: boolean }) => e.is_admin));
pass('promoted admin sees every company event');
assert.equal(
  (await people(admin, 'set_role', { userId: adminId, role: 'usher' })).data
    .code,
  'SELF',
);
pass('admins cannot demote themselves');
r = await people(admin, 'set_role', { userId: usherId, role: 'usher' });
assert.equal(r.data.ok, true);
dash = (await cmd(usher, 'dashboard')).data;
assert.deepEqual(
  dash.events.map((e: { id: string; role: string; is_admin: boolean }) => [
    e.id,
    e.role,
    e.is_admin,
  ]),
  [[eventB, 'usher', false]],
);
pass('demoted admin returns to their assigned events only');
const lone = await people(usher, 'list');
assert.equal(lone.error?.code, '42501');
list = (await people(admin, 'list')).data.data;
const row = list.people.find((p: { user_id: string }) => p.user_id === usherId);
assert.equal(row.role, 'usher');
assert.equal(row.name, 'Grace N');
assert.equal(list.people.length, 2);
pass('directory lists each person once with name, role and events');

// Existing confirmed account is added straight away.
const existingId = await account('existing');
r = await people(admin, 'invite', {
  email: email('existing'),
  role: 'supervisor',
  eventIds: [eventA],
  tokenHash: token().hash,
});
assert.equal(r.data.data.added, true);
const existing = await login(email('existing'));
assert.equal(
  (await cmd(existing, 'dashboard')).data.events[0].role,
  'supervisor',
);
assert.equal(
  (
    await people(admin, 'invite', {
      email: email('existing'),
      role: 'usher',
      eventIds: [],
      tokenHash: token().hash,
    })
  ).data.code,
  'ALREADY_MEMBER',
);
pass(
  'existing accounts get access without an invite link, and are not duplicated',
);
void existingId;

// Revoke, rotate and expiry.
const t2 = token();
r = await people(admin, 'invite', {
  email: email('later'),
  role: 'usher',
  eventIds: [],
  tokenHash: t2.hash,
});
const inviteId = r.data.data.inviteId;
const t3 = token();
await people(admin, 'resend_invite', { inviteId, tokenHash: t3.hash });
assert.equal(
  (await invite('preview', { tokenHash: t2.hash })).data.code,
  'INVALID',
);
assert.equal((await invite('preview', { tokenHash: t3.hash })).data.ok, true);
pass('new link replaces the old one');
await db.query(
  `update yingira.member_invites set expires_at=now()-interval '1 minute' where id=$1`,
  [inviteId],
);
assert.equal(
  (await invite('preview', { tokenHash: t3.hash })).data.code,
  'EXPIRED',
);
pass('expired links are refused');
await people(admin, 'revoke_invite', { inviteId });
assert.equal(
  (await invite('preview', { tokenHash: t3.hash })).data.code,
  'INVALID',
);
pass('cancelled invites are refused');

// Per-event Team tab additions show up in the company directory.
const perEventId = await account('perevent');
const gate = (await cmd(admin, 'event', { eventId: eventA })).data.gates[0].id;
r = await cmd(admin, 'assign_staff', {
  eventId: eventA,
  email: email('perevent'),
  gateId: gate,
  role: 'usher',
});
assert.ifError(r.error);
list = (await people(admin, 'list')).data.data;
assert.ok(
  list.people.some((p: { user_id: string }) => p.user_id === perEventId),
);
pass('staff added from an event Team tab appear in the directory');

console.log(`\n${passed} people checks passed`);
await db.end();
