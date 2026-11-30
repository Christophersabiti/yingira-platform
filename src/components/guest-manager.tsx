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
import { Download, Pencil, Search, Ticket, X } from 'lucide-react';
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
export function GuestManager({
  eventId,
  title,
  initial,
}: {
  eventId: string;
  title: string;
  initial: PlanningData;
}) {
  const [data, setData] = useState(initial),
    [search, setSearch] = useState(''),
    [category, setCategory] = useState(''),
    [editing, setEditing] = useState<PlanningGuest | null>(null),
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
    return data.guests.filter(
      (g) =>
        (!category || g.category === category) &&
        (!q ||
          [g.name, g.phone, g.email, g.tableLabel].some((v) =>
            v.toLowerCase().includes(q),
          )),
    );
  }, [data.guests, category, deferredSearch]);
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
        (t, g) => ({
          people: t.people + g.capacity,
          admitted: t.admitted + g.initialCount,
          unassigned: t.unassigned + (g.tableLabel ? 0 : 1),
        }),
        { people: 0, admitted: 0, unassigned: 0 },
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
        ]),
      ]),
      'yingira-guests.csv',
    );
  }
  return (
    <>
      <Link className="back-link" href={`/events/${eventId}`}>
        ← Event workspace
      </Link>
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
          <h2 id="guest-list-title">Guest list</h2>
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
        </div>
        <GuestTable
          guests={visible}
          eventId={eventId}
          stale={search !== deferredSearch}
          onEdit={openEditor}
        />
      </section>
      <GuestEditor guest={editing} onClose={closeEditor} onSave={saveGuest} />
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
        No guests match. Try another search or category.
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
      <td className="guest-name">{g.name}</td>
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

function GuestEditor({
  guest,
  onClose,
  onSave,
}: {
  guest: PlanningGuest | null;
  onClose: () => void;
  onSave: (original: PlanningGuest, guest: GuestInput) => Promise<void>;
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
      aria-label="Edit guest"
      onClose={onClose}
      onClick={(e) => {
        // A click on the dialog element itself is a click on the backdrop.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {guest && (
        <GuestEditorForm
          key={`${guest.id}:${guest.version}`}
          guest={guest}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </dialog>
  );
}

function GuestEditorForm({
  guest,
  onClose,
  onSave,
}: {
  guest: PlanningGuest;
  onClose: () => void;
  onSave: (original: PlanningGuest, guest: GuestInput) => Promise<void>;
}) {
  const [form, setForm] = useState<GuestInput>(() => ({
    name: guest.name,
    phone: guest.phone,
    email: guest.email,
    capacity: guest.capacity,
    tableLabel: guest.tableLabel,
    category: guest.category,
    note: guest.note,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      aria-label="Edit guest"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = guestSchema.safeParse(form);
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message || 'Check the highlighted values.',
          );
          return;
        }
        setSaving(true);
        setError('');
        onSave(guest, parsed.data)
          .catch((err) =>
            setError(err instanceof Error ? err.message : 'Please try again.'),
          )
          .finally(() => setSaving(false));
      }}
    >
      <header className="guest-drawer-head">
        <div>
          <span className="eyebrow">Edit guest</span>
          <h2 id="guest-drawer-title">{guest.name}</h2>
          <small>
            {guest.initialCount} of {guest.capacity} admitted · QR code stays
            the same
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
                min={f === 'capacity' ? guest.initialCount || 1 : undefined}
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
          {saving ? 'Saving…' : 'Save guest'}
        </button>
      </footer>
    </form>
  );
}
