'use client';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { Download, Pencil, Plus, Search, Ticket, X } from 'lucide-react';
import {
  csvText,
  downloadText,
  planningCall,
  guestSchema,
  type PlanningData,
  type PlanningGuest,
  type GuestInput,
} from '@/lib/planning';
import {
  fields,
  fieldLabels,
  suggestMapping,
  reviewRows,
  type GuestField,
} from '@/lib/guest-import';
import { EventNav } from './event-nav';
export function GuestManager({
  eventId,
  title,
  initial,
  initialAccess = '',
}: {
  eventId: string;
  title: string;
  initial: PlanningData;
  initialAccess?: '' | 'active' | 'revoked';
}) {
  const [data, setData] = useState(initial),
    [search, setSearch] = useState(''),
    [category, setCategory] = useState(''),
    [access, setAccess] = useState<'' | 'active' | 'revoked'>(initialAccess),
    [editing, setEditing] = useState<PlanningGuest | 'new' | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [sheets, setSheets] = useState<{ name: string; rows: string[][] }[]>(
      [],
    ),
    [sheet, setSheet] = useState(0),
    [mapping, setMapping] = useState<Record<GuestField, number>>(
      suggestMapping([]),
    ),
    [country, setCountry] = useState(''),
    [fileName, setFileName] = useState('Guest list'),
    [selected, setSelected] = useState<Set<number>>(new Set()),
    [step, setStep] = useState<'map' | 'review'>('map'),
    [progress, setProgress] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const rows = useMemo(() => sheets[sheet]?.rows || [], [sheets, sheet]);
  const review = useMemo(
    () => reviewRows(rows.slice(1), mapping, country, data.guests),
    [rows, mapping, country, data.guests],
  );
  // Typing stays instant; the (potentially long) table filters in the background.
  const deferredSearch = useDeferredValue(search);
  const visible = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const matches = data.guests.filter(
      (g) =>
        (!category || g.category === category) &&
        (!access || (access === 'revoked') === g.revoked) &&
        (!q ||
          [g.name, g.phone, g.email, g.tableLabel].some((v) =>
            v.toLowerCase().includes(q),
          )),
    );
    // Revoked invitations sit together at the bottom; order is otherwise kept.
    return matches.some((g) => g.revoked)
      ? [
          ...matches.filter((g) => !g.revoked),
          ...matches.filter((g) => g.revoked),
        ]
      : matches;
  }, [data.guests, category, access, deferredSearch]);
  const categories = useMemo(
    () =>
      Array.from(
        new Set(data.guests.map((g) => g.category).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b)),
    [data.guests],
  );
  const totals = useMemo(
    () =>
      visible.reduce(
        // A revoked invitation cannot be used at the gate, so its people are
        // not counted as allowed; they are reported separately instead.
        (t, g) => ({
          people: t.people + (g.revoked ? 0 : g.capacity),
          admitted: t.admitted + g.initialCount,
          unassigned: t.unassigned + (g.tableLabel || g.revoked ? 0 : 1),
          revoked: t.revoked + (g.revoked ? 1 : 0),
          revokedPeople: t.revokedPeople + (g.revoked ? g.capacity : 0),
        }),
        { people: 0, admitted: 0, unassigned: 0, revoked: 0, revokedPeople: 0 },
      ),
    [visible],
  );
  // Stable identity so memoized rows skip re-rendering when the editor opens.
  const openEditor = useCallback((g: PlanningGuest) => setEditing(g), []);
  const closeEditor = useCallback(() => setEditing(null), []);
  const saveGuest = useCallback(
    async (original: PlanningGuest, guest: GuestInput) => {
      await planningCall({
        action: 'save_guest',
        eventId,
        guestId: original.id,
        expectedVersion: original.version,
        guest,
      });
      // The server bumps version by exactly one on success, so update the row
      // in place instead of re-downloading the whole guest list.
      setData((d) => ({
        ...d,
        guests: d.guests.map((g) =>
          g.id === original.id
            ? { ...g, ...guest, version: original.version + 1 }
            : g,
        ),
      }));
      setEditing(null);
      setMessage('Guest updated. Existing QR and admissions are preserved.');
    },
    [eventId],
  );
  const openCreator = useCallback(() => setEditing('new'), []);
  const createGuest = useCallback(
    async (guest: GuestInput) => {
      const created = await guestCommand<{ data: { id: string } }>({
        action: 'create_guest',
        eventId,
        name: guest.name,
        phone: guest.phone,
        capacity: guest.capacity,
        tableLabel: guest.tableLabel,
      });
      let latest = await planningCall<PlanningData>({
        action: 'state',
        eventId,
      });
      const fresh = latest.guests.find((g) => g.id === created.data.id);
      // Email, category and note are saved in a second step.
      if (fresh && (guest.email || guest.category || guest.note)) {
        try {
          await planningCall({
            action: 'save_guest',
            eventId,
            guestId: fresh.id,
            expectedVersion: fresh.version,
            guest,
          });
          latest = await planningCall<PlanningData>({
            action: 'state',
            eventId,
          });
        } catch {
          setData(latest);
          setEditing(null);
          setMessage(
            `${guest.name} was added, but email, category or note did not save. Use Edit to add them.`,
          );
          return;
        }
      }
      setData(latest);
      setEditing(null);
      setMessage(
        `${guest.name} added with a new secure invitation. Nothing was sent.`,
      );
    },
    [eventId],
  );
  const changeAccess = useCallback(
    async (original: PlanningGuest, action: 'revoke' | 'reissue') => {
      await guestCommand({
        action,
        eventId,
        invitationId: original.id,
      });
      const latest = await planningCall<PlanningData>({
        action: 'state',
        eventId,
      });
      setData(latest);
      setEditing(null);
      setMessage(
        action === 'revoke'
          ? `${original.name}’s invitation is revoked. Their QR code and links no longer work.`
          : `${original.name} has a new invitation. The previous QR code and links no longer work.`,
      );
    },
    [eventId],
  );
  const deleteGuest = useCallback(
    async (original: PlanningGuest) => {
      let r: Response;
      try {
        r = await fetch('/api/guests/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventId, guestId: original.id }),
        });
      } catch {
        throw Error(
          'Unable to reach Yingira. Check your connection and retry.',
        );
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.message || 'Unable to delete this guest.');
      setData((current) => ({
        ...current,
        guests: current.guests.filter((g) => g.id !== original.id),
      }));
      setEditing(null);
      setMessage(`${original.name} was deleted.`);
    },
    [eventId],
  );
  async function refresh() {
    const d = await planningCall<PlanningData>({ action: 'state', eventId });
    setData(d);
    return d;
  }
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function run(id: string) {
    setProgress('Importing… You can leave and resume this saved job.');
    let remaining = 1;
    while (remaining) {
      const r = await planningCall<{ remaining: number }>({
        action: 'run_import',
        eventId,
        jobId: id,
      });
      remaining = r.remaining;
      setProgress(`${remaining} rows remaining`);
    }
    const updated = await refresh();
    const job = updated.jobs.find((j) => j.id === id);
    setMessage(
      `Import complete: ${job?.created || 0} created, ${job?.skipped || 0} duplicates skipped. No invitations were sent.`,
    );
    setSheets([]);
    setJobId(null);
    setProgress('');
  }
  function exportGuests() {
    downloadText(
      csvText([
        [
          'Name',
          'Phone',
          'Email',
          'Total people allowed',
          'Table',
          'Category',
          'Note',
          'Admitted',
          'Status',
        ],
        ...visible.map((g) => [
          g.name,
          g.phone,
          g.email,
          g.capacity,
          g.tableLabel,
          g.category,
          g.note,
          g.initialCount,
          g.revoked ? 'Revoked' : 'Active',
        ]),
      ]),
      'yingira-guests.csv',
    );
  }
  return (
    <>
      <EventNav eventId={eventId} title={title} />
      <div className="page-heading">
        <div>
          <span className="eyebrow">GUESTS · {title}</span>
          <h1>A place for everyone.</h1>
          <p>One row is one invitation, which may welcome several people.</p>
        </div>
        <button className="button secondary" onClick={exportGuests}>
          <Download size={16} aria-hidden="true" />
          Export filtered guests
        </button>
      </div>
      <div aria-live="polite">
        {message && <p className="notice">{message}</p>}
        {progress && <p className="notice">{progress}</p>}
      </div>
      <section className="panel">
        <h2>Import your guest list</h2>
        <p>
          CSV or Excel (.xlsx), up to 4 MB and 5,000 invitations. Your list is
          reviewed before anything is created.
        </p>
        <div className="support-actions">
          <button
            className="button secondary"
            onClick={() =>
              downloadText(
                csvText([
                  [
                    'Name',
                    'Phone',
                    'Email',
                    'Total people allowed',
                    'Table',
                    'Category',
                    'Note',
                  ],
                  ['Example Household', '', '', 2, 'Table 1', 'Family', ''],
                ]),
                'yingira-template.csv',
              )
            }
          >
            Download template
          </button>
          <label className="button secondary">
            Choose file
            <input
              aria-label="Guest spreadsheet"
              type="file"
              accept=".csv,.xlsx"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void work(async () => {
                  if (f.size > 4_000_000)
                    throw Error('File must be under 4 MB.');
                  const kind = f.name.split('.').pop()?.toLowerCase();
                  const r = await fetch(
                    `/api/planning/parse?eventId=${eventId}&kind=${kind}`,
                    { method: 'POST', body: f },
                  );
                  const result = await r.json();
                  if (!r.ok) throw Error(result.message);
                  setSheets(result.sheets);
                  setSheet(0);
                  setMapping(suggestMapping(result.sheets[0]?.rows[0] || []));
                  setFileName(f.name.slice(0, 100));
                  setStep('map');
                  setJobId(null);
                });
              }}
            />
          </label>
        </div>
        {sheets.length > 0 && (
          <div className="import-panel">
            <label>
              Worksheet
              <select
                disabled={busy}
                value={sheet}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setSheet(i);
                  setMapping(suggestMapping(sheets[i].rows[0] || []));
                  setStep('map');
                  setJobId(null);
                }}
              >
                {sheets.map((s, i) => (
                  <option key={i} value={i}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {step === 'map' ? (
              <>
                <h3>Match your columns</h3>
                <div className="form-grid">
                  {fields.map((f) => (
                    <label key={f}>
                      {fieldLabels[f]}
                      {['name', 'capacity'].includes(f) ? ' *' : ''}
                      <select
                        value={mapping[f]}
                        onChange={(e) =>
                          setMapping({
                            ...mapping,
                            [f]: Number(e.target.value),
                          })
                        }
                      >
                        <option value={-1}>Not provided</option>
                        {(rows[0] || []).map((h, i) => (
                          <option key={i} value={i}>
                            {h || `Column ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label>
                    Local phone numbers
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                    >
                      <option value="">
                        Require international format (or blank)
                      </option>
                      <option value="UG">
                        Convert Ugandan 07… numbers to +256…
                      </option>
                    </select>
                  </label>
                </div>
                <button
                  className="button"
                  disabled={mapping.name < 0 || mapping.capacity < 0}
                  onClick={() => {
                    setSelected(
                      new Set(
                        review
                          .filter((r) => !r.error && !r.duplicate)
                          .map((r) => r.rowKey),
                      ),
                    );
                    setStep('review');
                  }}
                >
                  Review guests
                </button>
              </>
            ) : (
              <>
                <h3>Review before importing</h3>
                <p>
                  {selected.size} invitations · up to{' '}
                  {review
                    .filter((r) => selected.has(r.rowKey))
                    .reduce((n, r) => n + r.guest.capacity, 0)}{' '}
                  people · {review.filter((r) => r.error).length} invalid rows
                </p>
                <p>
                  Possible duplicates are unselected. Select one explicitly to
                  keep it as a separate invitation.
                </p>
                <div className="support-actions">
                  <button
                    className="button secondary"
                    disabled={busy || !!jobId}
                    onClick={() => setStep('map')}
                  >
                    Back to columns
                  </button>
                  <button
                    className="button secondary"
                    onClick={() =>
                      downloadText(
                        csvText([
                          ['Source row', 'Problem', ...(rows[0] || [])],
                          ...review
                            .filter((r) => r.error || r.duplicate)
                            .map((r) => [
                              r.rowKey,
                              r.error || 'Possible duplicate',
                              ...r.original,
                            ]),
                        ]),
                        'yingira-import-review.csv',
                      )
                    }
                  >
                    Download review report
                  </button>
                </div>
                <div className="table-scroll import-preview">
                  <table>
                    <thead>
                      <tr>
                        <th>Include</th>
                        <th>Row</th>
                        <th>Name</th>
                        <th>Phone</th>
                        <th>People</th>
                        <th>Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {review.map((r) => (
                        <tr key={r.rowKey}>
                          <td>
                            <input
                              aria-label={`Include row ${r.rowKey}`}
                              type="checkbox"
                              disabled={!!r.error || busy || !!jobId}
                              checked={selected.has(r.rowKey)}
                              onChange={(e) =>
                                setSelected((s) => {
                                  const n = new Set(s);
                                  if (e.target.checked) n.add(r.rowKey);
                                  else n.delete(r.rowKey);
                                  return n;
                                })
                              }
                            />
                          </td>
                          <td>{r.rowKey}</td>
                          <td>{r.guest.name}</td>
                          <td>{r.guest.phone || '—'}</td>
                          <td>{r.guest.capacity || '—'}</td>
                          <td>
                            {r.error ||
                              (r.duplicate ? 'Possible duplicate' : 'Ready')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  className="button"
                  disabled={busy || !selected.size}
                  onClick={() =>
                    void work(async () => {
                      const id = jobId || crypto.randomUUID();
                      setJobId(id);
                      await planningCall({
                        action: 'create_import',
                        eventId,
                        jobId: id,
                        name: fileName,
                        rows: review
                          .filter((r) => selected.has(r.rowKey) && !r.error)
                          .map((r) => ({
                            ...r.guest,
                            rowKey: r.rowKey,
                            keepDuplicate: r.duplicate,
                          })),
                      });
                      await run(id);
                    })
                  }
                >
                  {busy
                    ? 'Importing…'
                    : jobId
                      ? 'Resume confirmed import'
                      : `Confirm import of ${selected.size} invitations`}
                </button>
              </>
            )}
          </div>
        )}
      </section>
      {data.jobs.length > 0 && (
        <details className="panel">
          <summary>Import history and recovery</summary>
          {data.jobs.map((j) => (
            <div className="job-row" key={j.id}>
              <span>
                <strong>{j.name}</strong> · {j.processed}/{j.total} processed ·{' '}
                {j.created} created · {j.skipped} skipped
              </span>
              {j.processed < j.total && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void work(() => run(j.id))}
                >
                  Resume import
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      <section className="panel guest-list" aria-labelledby="guest-list-title">
        <div className="guest-list-head">
          <div className="guest-list-title">
            <h2 id="guest-list-title">Guest list</h2>
            <button
              type="button"
              className="button secondary"
              onClick={openCreator}
            >
              <Plus size={16} aria-hidden="true" />
              Add guest
            </button>
          </div>
          <dl className="guest-stats">
            <div>
              <dt>Invitations</dt>
              <dd>{visible.length.toLocaleString()}</dd>
            </div>
            <div>
              <dt>People allowed</dt>
              <dd>{totals.people.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Admitted</dt>
              <dd>{totals.admitted.toLocaleString()}</dd>
            </div>
            <div>
              <dt>No table</dt>
              <dd>{totals.unassigned.toLocaleString()}</dd>
            </div>
            {totals.revoked > 0 && (
              <div className="guest-stat-revoked">
                <dt>Revoked</dt>
                <dd>{totals.revoked.toLocaleString()}</dd>
                <small>
                  {totals.revokedPeople.toLocaleString()}{' '}
                  {totals.revokedPeople === 1 ? 'person' : 'people'} not counted
                </small>
              </div>
            )}
          </dl>
        </div>
        <div className="guest-toolbar">
          <label className="guest-search">
            <span className="sr-only">Search guests</span>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search guests"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email or table"
            />
          </label>
          <label className="guest-filter">
            <span className="sr-only">Category</span>
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="guest-filter">
            <span className="sr-only">Invitation status</span>
            <select
              aria-label="Invitation status"
              value={access}
              onChange={(e) => setAccess(e.target.value as typeof access)}
            >
              <option value="">All invitations</option>
              <option value="active">Active only</option>
              <option value="revoked">Revoked only</option>
            </select>
          </label>
        </div>
        <GuestTable
          guests={visible}
          eventId={eventId}
          stale={search !== deferredSearch}
          onEdit={openEditor}
        />
      </section>
      <GuestEditor
        guest={editing}
        onClose={closeEditor}
        onSave={saveGuest}
        onCreate={createGuest}
        onAccess={changeAccess}
        onDelete={deleteGuest}
      />
    </>
  );
}

const GuestTable = memo(function GuestTable({
  guests,
  eventId,
  stale,
  onEdit,
}: {
  guests: PlanningGuest[];
  eventId: string;
  stale: boolean;
  onEdit: (g: PlanningGuest) => void;
}) {
  if (!guests.length)
    return (
      <p className="guest-empty">
        No guests match. Try another search, category or status.
      </p>
    );
  return (
    <div
      className="table-scroll guest-table-wrap"
      data-stale={stale || undefined}
    >
      <table className="guest-table">
        <thead>
          <tr>
            <th scope="col">Guest</th>
            <th scope="col">Contact</th>
            <th scope="col">Admitted</th>
            <th scope="col">Table</th>
            <th scope="col">Category</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {guests.map((g) => (
            <GuestRow key={g.id} guest={g} eventId={eventId} onEdit={onEdit} />
          ))}
        </tbody>
      </table>
    </div>
  );
});

const GuestRow = memo(function GuestRow({
  guest: g,
  eventId,
  onEdit,
}: {
  guest: PlanningGuest;
  eventId: string;
  onEdit: (g: PlanningGuest) => void;
}) {
  const full = g.initialCount >= g.capacity;
  return (
    <tr>
      <td className="guest-name">
        {g.name}
        {g.revoked && <span className="guest-tag revoked">Revoked</span>}
      </td>
      <td className={g.phone || g.email ? 'guest-contact' : 'guest-muted'}>
        {g.phone || g.email || 'Not collected'}
      </td>
      <td>
        <span className={`guest-pill${full ? ' done' : ''}`}>
          {g.initialCount}/{g.capacity}
        </span>
      </td>
      <td className={g.tableLabel ? undefined : 'guest-muted'}>
        {g.tableLabel || 'Unassigned'}
      </td>
      <td>
        {g.category ? (
          <span className="guest-tag">{g.category}</span>
        ) : (
          <span className="guest-muted">—</span>
        )}
      </td>
      <td className="guest-actions">
        <button
          type="button"
          className="guest-action"
          onClick={() => onEdit(g)}
        >
          <Pencil size={14} aria-hidden="true" />
          Edit
        </button>
        <Link
          className="guest-action"
          href={`/events/${eventId}/studio?guest=${g.id}`}
          // Hundreds of rows: don't prefetch a studio page per visible row.
          prefetch={false}
        >
          <Ticket size={14} aria-hidden="true" />
          Card & downloads
        </Link>
      </td>
    </tr>
  );
});

type AccessAction = 'revoke' | 'reissue';
async function guestCommand<T = unknown>(
  body: Record<string, unknown>,
): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw Error('Unable to reach Yingira. Check your connection and retry.');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false)
    throw Error(d.message || 'The action could not be completed.');
  return d as T;
}
const emptyGuest: GuestInput = {
  name: '',
  phone: '',
  email: '',
  capacity: 1,
  tableLabel: '',
  category: '',
  note: '',
};

function GuestEditor({
  guest,
  onClose,
  onSave,
  onCreate,
  onAccess,
  onDelete,
}: {
  guest: PlanningGuest | 'new' | null;
  onClose: () => void;
  onSave: (original: PlanningGuest, guest: GuestInput) => Promise<void>;
  onCreate: (guest: GuestInput) => Promise<void>;
  onAccess: (original: PlanningGuest, action: AccessAction) => Promise<void>;
  onDelete: (original: PlanningGuest) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (guest && !d.open) d.showModal();
    else if (!guest && d.open) d.close();
  }, [guest]);
  return (
    <dialog
      ref={ref}
      className="guest-drawer"
      aria-label={guest === 'new' ? 'Add guest' : 'Edit guest'}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dialog element itself is a click on the backdrop.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {guest && (
        <GuestEditorForm
          key={guest === 'new' ? 'new' : `${guest.id}:${guest.version}`}
          guest={guest === 'new' ? null : guest}
          onClose={onClose}
          onSave={onSave}
          onCreate={onCreate}
          onAccess={onAccess}
          onDelete={onDelete}
        />
      )}
    </dialog>
  );
}

function GuestEditorForm({
  guest,
  onClose,
  onSave,
  onCreate,
  onAccess,
  onDelete,
}: {
  guest: PlanningGuest | null;
  onClose: () => void;
  onSave: (original: PlanningGuest, guest: GuestInput) => Promise<void>;
  onCreate: (guest: GuestInput) => Promise<void>;
  onAccess: (original: PlanningGuest, action: AccessAction) => Promise<void>;
  onDelete: (original: PlanningGuest) => Promise<void>;
}) {
  const [form, setForm] = useState<GuestInput>(() =>
    guest
      ? {
          name: guest.name,
          phone: guest.phone,
          email: guest.email,
          capacity: guest.capacity,
          tableLabel: guest.tableLabel,
          category: guest.category,
          note: guest.note,
        }
      : emptyGuest,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  function act(fn: () => Promise<void>) {
    setSaving(true);
    setError('');
    fn()
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Please try again.'),
      )
      .finally(() => setSaving(false));
  }
  return (
    <form
      aria-label={guest ? 'Edit guest' : 'Add guest'}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = guestSchema.safeParse(form);
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message || 'Check the highlighted values.',
          );
          return;
        }
        act(() => (guest ? onSave(guest, parsed.data) : onCreate(parsed.data)));
      }}
    >
      <header className="guest-drawer-head">
        <div>
          <span className="eyebrow">{guest ? 'Edit guest' : 'Add guest'}</span>
          <h2 id="guest-drawer-title">
            {guest ? guest.name : 'New invitation'}
          </h2>
          <small>
            {guest
              ? guest.revoked
                ? 'Invitation revoked · QR code and links do not work'
                : `${guest.initialCount} of ${guest.capacity} admitted · QR code stays the same`
              : 'Creates a secure QR invitation. Nothing is sent to the guest.'}
          </small>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          onClick={onClose}
          disabled={saving}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="guest-drawer-body">
        {fields.map((f) =>
          f === 'note' ? (
            <label key={f}>
              {fieldLabels[f]}
              <textarea
                rows={3}
                maxLength={500}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
          ) : (
            <label key={f}>
              {fieldLabels[f]}
              <input
                type={
                  f === 'capacity'
                    ? 'number'
                    : f === 'email'
                      ? 'email'
                      : f === 'phone'
                        ? 'tel'
                        : 'text'
                }
                inputMode={f === 'capacity' ? 'numeric' : undefined}
                min={f === 'capacity' ? guest?.initialCount || 1 : undefined}
                max={f === 'capacity' ? 100 : undefined}
                placeholder={f === 'phone' ? '+256…' : undefined}
                required={f === 'name' || f === 'capacity'}
                value={form[f]}
                onChange={(e) =>
                  setForm({
                    ...form,
                    [f]:
                      f === 'capacity'
                        ? Number(e.target.value)
                        : e.target.value,
                  })
                }
              />
            </label>
          ),
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {guest && (
          <div className="guest-drawer-access">
            <strong>Invitation access</strong>
            {guest.revoked ? (
              <>
                <p>
                  Reissue creates a new QR code and link for this guest.
                  Admissions already recorded are kept.
                </p>
                <button
                  type="button"
                  className="button secondary"
                  disabled={saving}
                  onClick={() =>
                    window.confirm(
                      `Reissue ${guest.name}’s invitation with a new QR code?`,
                    ) && act(() => onAccess(guest, 'reissue'))
                  }
                >
                  Reissue invitation
                </button>
              </>
            ) : (
              <>
                <p>
                  Revoke stops this guest’s QR code and links from working. You
                  can reissue a new one later.
                </p>
                <button
                  type="button"
                  className="button secondary danger"
                  disabled={saving}
                  onClick={() =>
                    window.confirm(
                      `Revoke ${guest.name}’s invitation? Their QR code, printed card and shared links will stop working.`,
                    ) && act(() => onAccess(guest, 'revoke'))
                  }
                >
                  Revoke invitation
                </button>
              </>
            )}
          </div>
        )}
        {guest && (
          <div className="guest-drawer-access">
            <strong>Delete guest</strong>
            {guest.initialCount > 0 ? (
              <p>
                {guest.name} has been admitted, so their record is kept for the
                gate history. Revoke the invitation instead.
              </p>
            ) : (
              <>
                <p>
                  Permanently removes this guest, their QR code, links and RSVP.
                  This cannot be undone. Printed cards will stop working.
                </p>
                <button
                  type="button"
                  className="button secondary danger"
                  disabled={saving}
                  onClick={() =>
                    window.confirm(
                      `Permanently delete ${guest.name}? Their invitation, QR code, links and RSVP will be removed. This cannot be undone.`,
                    ) && act(() => onDelete(guest))
                  }
                >
                  Delete guest
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <footer className="guest-drawer-foot">
        <button
          className="button secondary"
          type="button"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </button>
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : guest ? 'Save guest' : 'Add guest'}
        </button>
      </footer>
    </form>
  );
}
