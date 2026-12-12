import { describe, expect, it } from 'vitest';
import {
  admissionsTimeline,
  computeInsights,
  delivery,
  gateActivity,
  latestEmailCounts,
  percent,
  type AttendanceRow,
} from '@/lib/insights';
import type { EventDetail } from '@/lib/contracts';
import type { OperationsState } from '@/lib/operations';
import { currentSection } from '@/components/event-nav';
import { eventLinks, isGuestView } from '@/lib/event-links';

const guest = (
  id: string,
  over: Partial<EventDetail['guests'][number]> = {},
): EventDetail['guests'][number] => ({
  id,
  name: id,
  phone_suffix: '0001',
  capacity: 1,
  initial_count: 0,
  table_label: '',
  token_ciphertext: null,
  revoked: false,
  ...over,
});
const opsGuest = (
  id: string,
  over: Partial<OperationsState['guests'][number]> = {},
): OperationsState['guests'][number] => ({
  id,
  name: id,
  email: '',
  category: '',
  capacity: 1,
  tableId: null,
  tableLabel: '',
  version: 1,
  members: [],
  responseRevision: 0,
  responseSource: null,
  revoked: false,
  suppressed: false,
  ...over,
});
const yes = { name: 'A', response: 'yes' as const, meal: '', dietary: '' };
const no = { name: 'B', response: 'no' as const, meal: '', dietary: '' };

describe('computeInsights', () => {
  const event = {
    guests: [
      guest('a', { capacity: 2, initial_count: 2, table_label: 'Table 2' }),
      guest('b', { capacity: 1, table_label: 'Table 10' }),
      guest('c', { capacity: 3 }),
      guest('r', { capacity: 4, revoked: true, table_label: 'Table 2' }),
    ],
    metrics: { invitations: 4, capacity: 6, admitted: 2, inside: 1 },
  };
  const operations: OperationsState = {
    rsvpEnabled: true,
    rsvpDeadline: null,
    tables: [],
    messages: [],
    guests: [
      opsGuest('a', {
        capacity: 2,
        tableLabel: 'Table 2',
        members: [yes, yes],
        responseRevision: 1,
      }),
      opsGuest('b', {
        tableLabel: 'Table 10',
        members: [no],
        responseRevision: 2,
      }),
      opsGuest('c', { capacity: 3 }),
      opsGuest('r', {
        capacity: 4,
        revoked: true,
        tableLabel: 'Table 2',
        responseRevision: 1,
        members: [yes],
      }),
    ],
  };

  it('leaves revoked invitations out of allowed people and replies', () => {
    const s = computeInsights(event, operations, null);
    expect(s.invitations).toBe(4);
    expect(s.active).toBe(3);
    expect(s.revoked).toBe(1);
    expect(s.allowed).toBe(6);
    expect(s.admissionRate).toBeCloseTo(2 / 6);
    expect(s.responses).toEqual({
      enabled: true,
      accepted: 1,
      declined: 1,
      pending: 1,
      peopleAttending: 2,
      peopleDeclined: 1,
    });
  });

  it('counts arrivals, plus-ones and seating from active invitations', () => {
    const s = computeInsights(event, operations, null);
    expect(s.householdsArrived).toBe(1);
    expect(s.householdsWaiting).toBe(2);
    expect(s.plusOneHouseholds).toBe(2);
    expect(s.plusOnePeople).toBe(1 + 2);
    expect(s.seating.seated).toBe(2);
    expect(s.seating.unseated).toBe(1);
    expect(s.seating.unseatedPeople).toBe(3);
    expect(s.seating.seatedIds).toEqual(['a', 'b']);
    // Natural order; the revoked guest's seats are kept apart at Table 2.
    expect(s.seating.tables).toEqual([
      { name: 'Table 2', people: 2, revoked: 4, capacity: null },
      { name: 'Table 10', people: 1, revoked: 0, capacity: null },
    ]);
  });

  it('uses managed tables and their capacity when they exist', () => {
    const s = computeInsights(
      event,
      {
        ...operations,
        tables: [{ id: 't1', name: 'Top table', capacity: 4, reserved: 9 }],
        guests: operations.guests.map((g) =>
          g.id === 'c' ? { ...g, tableId: 't1' } : g,
        ),
      },
      null,
    );
    expect(s.seating.managed).toBe(true);
    expect(s.seating.seated).toBe(3);
    expect(s.seating.tables).toContainEqual({
      name: 'Top table',
      people: 3,
      revoked: 0,
      capacity: 4,
    });
  });

  it('still works without responses or attendance history', () => {
    const s = computeInsights(event, null, null);
    expect(s.responses).toBeNull();
    expect(s.email).toBeNull();
    expect(s.gates).toBeNull();
    expect(s.timeline).toBeNull();
    expect(s.reached).toBeNull();
    expect(s.seating.seated).toBe(2);
  });
});

describe('attendance', () => {
  const rows: AttendanceRow[] = [
    { t: '2026-12-12T15:02:00Z', k: 'INITIAL_ENTRY', q: 2, g: 'Main gate' },
    { t: '2026-12-12T15:10:00Z', k: 'INITIAL_ENTRY', q: 1, g: 'Side gate' },
    { t: '2026-12-12T15:40:00Z', k: 'EXIT', q: 1, g: 'Main gate' },
    { t: '2026-12-12T15:47:00Z', k: 'REENTRY', q: 1, g: 'Main gate' },
    { t: '2026-12-12T15:50:00Z', k: 'INITIAL_ENTRY', q: 3, g: 'Main gate' },
  ];
  it('builds a cumulative timeline with empty steps filled in', () => {
    expect(admissionsTimeline(rows)).toEqual([
      { at: '2026-12-12T15:00:00.000Z', admitted: 3, total: 3 },
      { at: '2026-12-12T15:15:00.000Z', admitted: 0, total: 3 },
      { at: '2026-12-12T15:30:00.000Z', admitted: 0, total: 3 },
      { at: '2026-12-12T15:45:00.000Z', admitted: 3, total: 6 },
    ]);
    expect(admissionsTimeline([])).toEqual([]);
  });
  it('splits entries, re-entries and exits by gate', () => {
    expect(gateActivity(rows)).toEqual([
      { gate: 'Main gate', entries: 5, reentries: 1, exits: 1 },
      { gate: 'Side gate', entries: 1, reentries: 0, exits: 0 },
    ]);
  });
});

describe('delivery', () => {
  it('groups provider statuses and ignores cancelled sends', () => {
    expect(
      delivery(
        { read: 2, delivered: 3, sent: 1, queued: 4, failed: 1, cancelled: 9 },
        {
          read: 'reached',
          delivered: 'reached',
          sent: 'sent',
          queued: 'pending',
          failed: 'failed',
        },
      ),
    ).toEqual({ reached: 5, sent: 1, pending: 4, failed: 1, total: 11 });
  });
  it('keeps only the newest email per guest', () => {
    const m = (guestName: string, status: string) => ({
      id: guestName + status,
      campaignId: 'c',
      guestName,
      recipient: `${guestName}@x.test`,
      status,
      lastError: null,
      updatedAt: '',
      kind: 'invitation',
      subject: '',
    });
    expect(
      latestEmailCounts([
        m('a', 'delivered'),
        m('a', 'bounced'),
        m('b', 'queued'),
      ]),
    ).toEqual({ delivered: 1, queued: 1 });
  });
});

describe('links and navigation', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  it('points each figure at a filtered view', () => {
    const to = eventLinks(id);
    expect(to.guestList('revoked')).toBe(
      `/events/${id}?show=revoked#guest-list`,
    );
    expect(to.responses('pending')).toBe(
      `/events/${id}/operations?tab=responses&filter=pending`,
    );
    expect(to.guests('revoked')).toBe(`/events/${id}/guests?status=revoked`);
    expect(isGuestView('plus-ones')).toBe(true);
    expect(isGuestView('toString')).toBe(false);
  });
  it('knows which section a path belongs to', () => {
    expect(currentSection(`/events/${id}`, id).label).toBe('Overview');
    expect(currentSection(`/events/${id}/billing`, id).label).toBe('Billing');
    expect(currentSection(`/events/${id}/insights`, id).label).toBe('Insights');
  });
  it('formats percentages without dividing by zero', () => {
    expect(percent(1, 3)).toBe('33%');
    expect(percent(1, 0)).toBe('—');
  });
});
