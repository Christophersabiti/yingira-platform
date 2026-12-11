'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Link2,
  Mail,
  MessageCircle,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  inviteMessage,
  memberRoles,
  roleHelp,
  roleLabels,
  type Directory,
  type MemberRole,
  type PeopleCommand,
  type Person,
} from '@/lib/people';
type Reply = {
  ok: boolean;
  message?: string;
  data?: { link?: string; added?: boolean };
};
type Body = PeopleCommand extends infer C
  ? C extends PeopleCommand
    ? Omit<C, 'organizationId'>
    : never
  : never;
function useCommand(organizationId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  async function run(key: string, body: Body): Promise<Reply | null> {
    if (busy) return null;
    setBusy(key);
    setError('');
    try {
      const response = await fetch('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, organizationId }),
      });
      const reply = (await response.json()) as Reply;
      if (!reply.ok) setError(reply.message ?? 'The change was not saved.');
      else router.refresh();
      return reply;
    } catch {
      setError(
        'The result could not be confirmed. Refresh to check before trying again.',
      );
      return null;
    } finally {
      setBusy('');
    }
  }
  return { run, busy, error, setError };
}
function ShareLink({
  link,
  email,
  organization,
  role,
  onClose,
}: {
  link: string;
  email: string;
  organization: string;
  role: MemberRole;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = inviteMessage(organization, role, link);
  return (
    <div className="invite-result" role="status">
      <div className="invite-result-head">
        <span className="success-icon">
          <Link2 size={18} />
        </span>
        <div>
          <strong>Invite ready for {email}</strong>
          <small>
            Send this personal link. It works once and expires in 7 days. You
            won’t see it again, but you can create a new one anytime.
          </small>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="invite-link">
        <input readOnly value={link} aria-label="Invite link" />
        <button
          className="button small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <div className="row-actions">
        <a
          className="button small secondary"
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={15} /> Share on WhatsApp
        </a>
        <a
          className="button small secondary"
          href={`mailto:${email}?subject=${encodeURIComponent(`Join ${organization} on Yingira`)}&body=${encodeURIComponent(text)}`}
        >
          <Mail size={15} /> Send by email
        </a>
      </div>
    </div>
  );
}
function EventPicker({
  events,
  selected,
  onChange,
}: {
  events: Directory['events'];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  if (events.length === 0)
    return (
      <p className="muted">
        No events yet. You can assign events after creating them.
      </p>
    );
  return (
    <div className="event-checks">
      {events.map((e) => (
        <label key={e.id} className="check-chip">
          <input
            type="checkbox"
            checked={selected.includes(e.id)}
            onChange={(x) =>
              onChange(
                x.target.checked
                  ? [...selected, e.id]
                  : selected.filter((id) => id !== e.id),
              )
            }
          />
          <span>
            {e.title}
            <small>
              {new Date(e.starts_at).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </small>
          </span>
        </label>
      ))}
    </div>
  );
}
function PersonRow({
  person,
  directory,
  command,
}: {
  person: Person;
  directory: Directory;
  command: ReturnType<typeof useCommand>;
}) {
  const [editing, setEditing] = useState(false);
  const [events, setEvents] = useState(person.events.map((e) => e.id));
  const self = person.user_id === directory.me;
  const key = (k: string) => `${person.user_id}:${k}`;
  return (
    <tr className={person.active ? '' : 'inactive-row'}>
      <td>
        <strong>{person.name || person.email}</strong>
        {person.name && <small>{person.email}</small>}
        {self && <small>That’s you</small>}
      </td>
      <td>
        <select
          aria-label={`Role for ${person.email}`}
          value={person.role}
          disabled={self || Boolean(command.busy)}
          onChange={async (e) => {
            const role = e.target.value as MemberRole;
            if (
              (role === 'admin' || person.role === 'admin') &&
              !confirm(
                role === 'admin'
                  ? `Make ${person.email} an admin? Admins see every event and can manage the team.`
                  : `Remove admin rights from ${person.email}? They will only see the events you assign.`,
              )
            ) {
              e.target.value = person.role;
              return;
            }
            await command.run(key('role'), {
              action: 'set_role',
              userId: person.user_id,
              role,
            });
          }}
        >
          {memberRoles.map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
        </select>
      </td>
      <td>
        {person.role === 'admin' ? (
          <span className="muted">All events</span>
        ) : editing ? (
          <div className="event-editor">
            <EventPicker
              events={directory.events}
              selected={events}
              onChange={setEvents}
            />
            <div className="row-actions">
              <button
                className="button small"
                disabled={Boolean(command.busy)}
                onClick={async () => {
                  const r = await command.run(key('events'), {
                    action: 'set_events',
                    userId: person.user_id,
                    eventIds: events,
                  });
                  if (r?.ok) setEditing(false);
                }}
              >
                {command.busy === key('events') ? 'Saving…' : 'Save events'}
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setEvents(person.events.map((e) => e.id));
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="chips">
            {person.events.length === 0 ? (
              <span className="muted">No events assigned</span>
            ) : (
              person.events.map((e) => (
                <span className="chip" key={e.id}>
                  {e.title}
                </span>
              ))
            )}
            <button className="text-button" onClick={() => setEditing(true)}>
              {person.events.length ? 'Change' : 'Assign events'}
            </button>
          </div>
        )}
      </td>
      <td>
        <span className={`badge ${person.active ? 'green' : ''}`}>
          {person.active ? 'Active' : 'Deactivated'}
        </span>
        {person.on_shift && <small>On shift now</small>}
      </td>
      <td>
        {!self && (
          <button
            className="text-button"
            disabled={Boolean(command.busy)}
            onClick={async () => {
              if (
                person.active &&
                !confirm(
                  `Deactivate ${person.email}? They lose access to every event right away. You can reactivate them later.`,
                )
              )
                return;
              await command.run(key('active'), {
                action: 'set_active',
                userId: person.user_id,
                active: !person.active,
              });
            }}
          >
            {person.active ? (
              <span className="danger">Deactivate</span>
            ) : (
              'Reactivate'
            )}
          </button>
        )}
      </td>
    </tr>
  );
}
export function TeamManager({
  directory,
  organizations,
}: {
  directory: Directory;
  organizations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const command = useCommand(directory.organization.id);
  const [inviting, setInviting] = useState(directory.people.length <= 1);
  const [role, setRole] = useState<MemberRole>('usher');
  const [events, setEvents] = useState<string[]>([]);
  const [shared, setShared] = useState<{
    link: string;
    email: string;
    role: MemberRole;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | MemberRole>('all');
  const people = useMemo(
    () =>
      directory.people.filter(
        (p) =>
          (filter === 'all' || p.role === filter) &&
          `${p.name ?? ''} ${p.email}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      ),
    [directory.people, filter, search],
  );
  const active = directory.people.filter((p) => p.active);
  const count = (r: MemberRole) => active.filter((p) => p.role === r).length;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{directory.organization.name}</span>
          <h1>
            Your team<span className="accent">.</span>
          </h1>
          <p>
            Invite people once, give them a role, and choose which events they
            can see.
          </p>
        </div>
        <div className="row-actions">
          {organizations.length > 1 && (
            <select
              aria-label="Company"
              value={directory.organization.id}
              onChange={(e) => router.push(`/team?org=${e.target.value}`)}
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          <button className="button" onClick={() => setInviting(!inviting)}>
            {inviting ? <X size={17} /> : <UserPlus size={17} />}
            {inviting ? 'Close' : 'Invite people'}
          </button>
        </div>
      </div>
      <div className="metrics">
        <div className="metric">
          <span>Admins</span>
          <strong>{count('admin')}</strong>
        </div>
        <div className="metric">
          <span>Supervisors</span>
          <strong>{count('supervisor')}</strong>
        </div>
        <div className="metric">
          <span>Ushers</span>
          <strong>{count('usher')}</strong>
        </div>
        <div className="metric">
          <span>Pending invites</span>
          <strong>{directory.invites.length}</strong>
        </div>
      </div>
      {shared && (
        <ShareLink
          {...shared}
          organization={directory.organization.name}
          onClose={() => setShared(null)}
        />
      )}
      {notice && (
        <div className="notice" role="status">
          <Check size={16} /> {notice}
        </div>
      )}
      {command.error && (
        <div className="notice error" role="alert">
          {command.error}
        </div>
      )}
      {inviting && (
        <section className="panel">
          <h2>Invite someone</h2>
          <p className="muted">
            They get a personal link, set a password, and land straight in their
            events. No confirmation email, no waiting.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const email = String(data.get('email'));
              setNotice('');
              const reply = await command.run('invite', {
                action: 'invite',
                email,
                name: String(data.get('name') ?? ''),
                role,
                eventIds: role === 'admin' ? [] : events,
              });
              if (!reply?.ok) return;
              form.reset();
              setEvents([]);
              if (reply.data?.link)
                setShared({ link: reply.data.link, email, role });
              else
                setNotice(
                  `${email} already had a Yingira account and now has access. They can sign in right away.`,
                );
            }}
          >
            <div className="form-grid">
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  required
                  maxLength={254}
                  placeholder="name@example.com"
                />
              </label>
              <label>
                Full name (optional)
                <input name="name" maxLength={120} placeholder="e.g. Grace" />
              </label>
            </div>
            <fieldset className="role-cards">
              <legend>Role</legend>
              {memberRoles.map((r) => (
                <label
                  key={r}
                  className={`role-card ${role === r ? 'selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={r}
                    checked={role === r}
                    onChange={() => setRole(r)}
                  />
                  <strong>{roleLabels[r]}</strong>
                  <small>{roleHelp[r]}</small>
                </label>
              ))}
            </fieldset>
            {role !== 'admin' && (
              <fieldset className="event-fieldset">
                <legend>Events they can see</legend>
                <EventPicker
                  events={directory.events}
                  selected={events}
                  onChange={setEvents}
                />
              </fieldset>
            )}
            <button className="button" disabled={Boolean(command.busy)}>
              <UserPlus size={17} />
              {command.busy === 'invite' ? 'Creating invite…' : 'Create invite'}
            </button>
          </form>
        </section>
      )}
      {directory.invites.length > 0 && (
        <section className="panel">
          <h2>Waiting to join</h2>
          <div className="team-list">
            {directory.invites.map((i) => (
              <div key={i.id}>
                <div>
                  <strong>{i.name ? `${i.name} · ${i.email}` : i.email}</strong>
                  <small>
                    {roleLabels[i.role]}
                    {i.role !== 'admin' &&
                      ` · ${i.events.map((e) => e.title).join(', ') || 'No events yet'}`}
                    {' · '}
                    {i.expired ? (
                      <span className="danger">Link expired</span>
                    ) : (
                      `Link valid until ${new Date(i.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                    )}
                  </small>
                </div>
                <div className="row-actions">
                  <button
                    className="button"
                    disabled={Boolean(command.busy)}
                    onClick={async () => {
                      const r = await command.run(`resend:${i.id}`, {
                        action: 'resend_invite',
                        inviteId: i.id,
                      });
                      if (r?.ok && r.data?.link)
                        setShared({
                          link: r.data.link,
                          email: i.email,
                          role: i.role,
                        });
                    }}
                  >
                    New link
                  </button>
                  <button
                    className="button"
                    disabled={Boolean(command.busy)}
                    onClick={() =>
                      command.run(`revoke:${i.id}`, {
                        action: 'revoke_invite',
                        inviteId: i.id,
                      })
                    }
                  >
                    Cancel invite
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="section-heading">
        <h2>
          People <span className="count">{directory.people.length}</span>
        </h2>
        <div className="row-actions">
          <label className="search-field">
            <Search size={15} />
            <input
              aria-label="Search people"
              placeholder="Search name or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter by role"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | MemberRole)}
          >
            <option value="all">All roles</option>
            {memberRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}s
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="table-wrap people-table">
        <table>
          <thead>
            <tr>
              <th>PERSON</th>
              <th>ROLE</th>
              <th>EVENTS</th>
              <th>STATUS</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <PersonRow
                key={`${p.user_id}:${p.role}:${p.active}:${p.events.map((e) => e.id).join()}`}
                person={p}
                directory={directory}
                command={command}
              />
            ))}
            {people.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No one matches that search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Ushers and supervisors only see the events assigned to them here. To
        change someone’s gate, open the event’s Team tab.
      </p>
    </>
  );
}
