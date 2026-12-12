import type { EventDetail } from './contracts';
import type { OperationsState } from './operations';

/** One gate movement, as returned by `yingira_event_insights`. */
export type AttendanceRow = {
  t: string;
  k: 'INITIAL_ENTRY' | 'EXIT' | 'REENTRY';
  q: number;
  g: string;
};
/** Raw result of `yingira_event_insights`; null when the RPC is not deployed. */
export type InsightsRaw = {
  attendance: AttendanceRow[];
  email: Record<string, number>;
  whatsapp: Record<string, number>;
  /** Active invitations confirmed delivered on either channel. */
  reached: number;
};

export type DeliveryBucket = 'reached' | 'sent' | 'pending' | 'failed';
export type Delivery = Record<DeliveryBucket, number> & { total: number };
export type TableFill = {
  name: string;
  /** People on active invitations at this table. */
  people: number;
  /** People on revoked invitations still assigned to this table. */
  revoked: number;
  capacity: number | null;
};
export type GateActivity = {
  gate: string;
  entries: number;
  reentries: number;
  exits: number;
};
export type TimelinePoint = { at: string; admitted: number; total: number };

export type EventInsights = {
  invitations: number;
  active: number;
  revoked: number;
  allowed: number;
  admitted: number;
  inside: number;
  /** admitted ÷ allowed, 0..1 (can exceed 1 only if revoked guests were admitted). */
  admissionRate: number;
  householdsArrived: number;
  /** Active invitations whose guests have not reached a gate yet. */
  householdsWaiting: number;
  plusOneHouseholds: number;
  plusOnePeople: number;
  /** Null when responses could not be loaded. */
  responses: {
    enabled: boolean;
    accepted: number;
    declined: number;
    pending: number;
    peopleAttending: number;
    peopleDeclined: number;
  } | null;
  seating: {
    seated: number;
    unseated: number;
    seatedPeople: number;
    unseatedPeople: number;
    tables: TableFill[];
    managed: boolean;
    /** Ids of active invitations with a managed table or a table label. */
    seatedIds: string[];
  };
  email: Delivery | null;
  whatsapp: Delivery | null;
  /** Invitations confirmed delivered by email or WhatsApp; null if unknown. */
  reached: number | null;
  /** Null when attendance history is unavailable (RPC not deployed). */
  gates: GateActivity[] | null;
  exits: number | null;
  timeline: TimelinePoint[] | null;
};

const emailBuckets: Record<string, DeliveryBucket> = {
  delivered: 'reached',
  accepted: 'sent',
  queued: 'pending',
  sending: 'pending',
  unknown: 'pending',
  bounced: 'failed',
  complained: 'failed',
  failed: 'failed',
};
const whatsappBuckets: Record<string, DeliveryBucket> = {
  read: 'reached',
  delivered: 'reached',
  sent: 'sent',
  accepted: 'sent',
  queued: 'pending',
  sending: 'pending',
  unknown: 'pending',
  failed: 'failed',
};

export function delivery(
  counts: Record<string, number>,
  map: Record<string, DeliveryBucket>,
): Delivery {
  const d: Delivery = { reached: 0, sent: 0, pending: 0, failed: 0, total: 0 };
  for (const [status, n] of Object.entries(counts)) {
    const bucket = map[status];
    if (!bucket) continue; // cancelled sends never reached anyone
    d[bucket] += n;
    d.total += n;
  }
  return d;
}

/** Latest status per guest from the operations message list (newest first). */
export function latestEmailCounts(messages: OperationsState['messages']) {
  const seen = new Map<string, string>();
  for (const m of messages) {
    const key = `${m.guestName}\u0000${m.recipient}`;
    if (!seen.has(key)) seen.set(key, m.status);
  }
  const counts: Record<string, number> = {};
  for (const s of seen.values()) counts[s] = (counts[s] || 0) + 1;
  return counts;
}

/** Cumulative people admitted, bucketed into even steps of `stepMinutes`. */
export function admissionsTimeline(
  rows: AttendanceRow[],
  stepMinutes = 15,
): TimelinePoint[] {
  const entries = rows
    .filter((r) => r.k === 'INITIAL_ENTRY')
    .map((r) => ({ at: Date.parse(r.t), q: r.q }))
    .filter((r) => Number.isFinite(r.at))
    .sort((a, b) => a.at - b.at);
  if (!entries.length) return [];
  const step = stepMinutes * 60_000;
  const start = Math.floor(entries[0].at / step) * step;
  const end = Math.floor(entries[entries.length - 1].at / step) * step;
  const points: TimelinePoint[] = [];
  let i = 0,
    total = 0;
  for (let t = start; t <= end; t += step) {
    let admitted = 0;
    while (i < entries.length && entries[i].at < t + step) {
      admitted += entries[i].q;
      i++;
    }
    total += admitted;
    points.push({ at: new Date(t).toISOString(), admitted, total });
  }
  return points;
}

export function gateActivity(rows: AttendanceRow[]): GateActivity[] {
  const byGate = new Map<string, GateActivity>();
  for (const r of rows) {
    const g = byGate.get(r.g) || {
      gate: r.g,
      entries: 0,
      reentries: 0,
      exits: 0,
    };
    if (r.k === 'INITIAL_ENTRY') g.entries += r.q;
    else if (r.k === 'REENTRY') g.reentries += r.q;
    else g.exits += r.q;
    byGate.set(r.g, g);
  }
  return [...byGate.values()].sort(
    (a, b) => b.entries + b.reentries - (a.entries + a.reentries),
  );
}

/** Orders "Table 2" before "Table 10"; unlabelled guests are left out. */
const tableOrder = new Intl.Collator('en', { numeric: true }).compare;

export function computeInsights(
  event: Pick<EventDetail, 'guests' | 'metrics'>,
  operations: OperationsState | null,
  raw: InsightsRaw | null,
): EventInsights {
  const active = event.guests.filter((g) => !g.revoked);
  const revoked = event.guests.length - active.length;
  const allowed = active.reduce((n, g) => n + g.capacity, 0);
  const admitted = event.metrics.admitted;
  const opsGuests = operations?.guests.filter((g) => !g.revoked) ?? null;

  let responses: EventInsights['responses'] = null;
  if (operations && opsGuests) {
    responses = {
      enabled: operations.rsvpEnabled,
      accepted: 0,
      declined: 0,
      pending: 0,
      peopleAttending: 0,
      peopleDeclined: 0,
    };
    for (const g of opsGuests) {
      const yes = g.members.filter((m) => m.response === 'yes').length;
      if (!g.responseRevision) responses.pending++;
      else if (yes) responses.accepted++;
      else responses.declined++;
      responses.peopleAttending += yes;
      responses.peopleDeclined += g.members.length - yes;
    }
  }

  // Seating: a guest is seated with a managed table or a free-text table label.
  const managed = (operations?.tables.length ?? 0) > 0;
  const seatOf = (
    g:
      | OperationsState['guests'][number]
      | EventDetail['guests'][number],
  ) =>
    'tableId' in g
      ? {
          id: g.id,
          capacity: g.capacity,
          revoked: g.revoked,
          tableId: g.tableId,
          label: g.tableLabel,
        }
      : {
          id: g.id,
          capacity: g.capacity,
          revoked: g.revoked,
          tableId: null,
          label: g.table_label,
        };
  const allSeats = (operations?.guests ?? event.guests).map(seatOf);
  const seatingGuests = allSeats.filter((g) => !g.revoked);
  const seated = seatingGuests.filter((g) => g.tableId || g.label.trim());
  const tables: TableFill[] = [];
  const sum = (list: typeof allSeats) => list.reduce((n, g) => n + g.capacity, 0);
  if (managed && operations) {
    for (const t of operations.tables) {
      const here = allSeats.filter((g) => g.tableId === t.id);
      tables.push({
        name: t.name,
        capacity: t.capacity,
        people: sum(here.filter((g) => !g.revoked)),
        revoked: sum(here.filter((g) => g.revoked)),
      });
    }
  }
  const byLabel = new Map<string, { people: number; revoked: number }>();
  for (const g of allSeats) {
    const label = g.label.trim();
    if (g.tableId || !label) continue;
    const row = byLabel.get(label) ?? { people: 0, revoked: 0 };
    if (g.revoked) row.revoked += g.capacity;
    else row.people += g.capacity;
    byLabel.set(label, row);
  }
  for (const [name, row] of byLabel)
    tables.push({ name, ...row, capacity: null });
  tables.sort((a, b) => tableOrder(a.name, b.name));

  const email = raw
    ? delivery(raw.email, emailBuckets)
    : operations
      ? delivery(latestEmailCounts(operations.messages), emailBuckets)
      : null;
  const whatsapp = raw ? delivery(raw.whatsapp, whatsappBuckets) : null;
  const gates = raw ? gateActivity(raw.attendance) : null;

  return {
    invitations: event.guests.length,
    active: active.length,
    revoked,
    allowed,
    admitted,
    inside: event.metrics.inside,
    admissionRate: allowed ? admitted / allowed : 0,
    householdsArrived: active.filter((g) => g.initial_count > 0).length,
    householdsWaiting: active.filter((g) => g.initial_count === 0).length,
    plusOneHouseholds: active.filter((g) => g.capacity > 1).length,
    plusOnePeople: active.reduce((n, g) => n + Math.max(0, g.capacity - 1), 0),
    responses,
    seating: {
      seated: seated.length,
      unseated: seatingGuests.length - seated.length,
      seatedPeople: seated.reduce((n, g) => n + g.capacity, 0),
      unseatedPeople:
        seatingGuests.reduce((n, g) => n + g.capacity, 0) -
        seated.reduce((n, g) => n + g.capacity, 0),
      tables,
      managed,
      seatedIds: seated.map((g) => g.id),
    },
    email,
    whatsapp,
    reached: raw ? raw.reached : email ? email.reached : null,
    gates,
    exits: gates ? gates.reduce((n, g) => n + g.exits, 0) : null,
    timeline: raw ? admissionsTimeline(raw.attendance) : null,
  };
}

/** Whole-number percentage, "—" when there is no denominator. */
export function percent(part: number, whole: number) {
  return whole ? `${Math.round((part / whole) * 100)}%` : '—';
}

const nf = new Intl.NumberFormat('en-GB');
/** Thousands-separated whole number, the way every figure is shown. */
export const fmt = (n: number) => nf.format(n);
