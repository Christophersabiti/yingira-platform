'use client';
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import {
  fmt,
  percent,
  type Delivery,
  type EventInsights,
} from '@/lib/insights';
import { eventLinks } from '@/lib/event-links';
import { EventNav } from './event-nav';
import {
  BarList,
  ColumnChart,
  DataTable,
  LineChart,
  SegmentedBar,
  series,
} from './insights-charts';

function Panel({
  id,
  title,
  sub,
  link,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  link: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section
      className="panel insight-panel"
      id={id}
      aria-labelledby={`${id}-h`}
    >
      <div className="insight-head">
        <div>
          <h2 id={`${id}-h`}>{title}</h2>
          <p className="muted">{sub}</p>
        </div>
        <Link className="text-button" href={link.href}>
          {link.label} <ArrowUpRight size={14} />
        </Link>
      </div>
      {children}
    </section>
  );
}

function Unavailable() {
  return (
    <p className="notice chart-empty">
      Gate history needs the latest database update (the
      <code> yingira_event_insights </code> function). The rest of this page
      works without it.
    </p>
  );
}

const deliveryParts = (d: Delivery, href: string) => [
  { label: 'Delivered', value: d.reached, color: series.one, href },
  { label: 'Sent', value: d.sent, color: series.three, href },
  {
    label: 'Waiting to send',
    value: d.pending,
    color: series.neutral,
    ink: 'dark' as const,
    href,
  },
  { label: 'Failed', value: d.failed, color: series.critical, href },
];

export function InsightsDashboard({
  event,
  insights: s,
}: {
  event: { id: string; title: string; timezone: string };
  insights: EventInsights;
}) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [router]);
  const to = eventLinks(event.id);
  const r = s.responses;
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-GB', {
      timeZone: event.timezone,
      hour: '2-digit',
      minute: '2-digit',
    });
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', {
      timeZone: event.timezone,
      day: 'numeric',
      month: 'short',
    });
  const timeline = s.timeline ?? [];
  const multiDay =
    timeline.length > 1 &&
    day(timeline[0].at) !== day(timeline[timeline.length - 1].at);
  const tick = (iso: string) =>
    multiDay ? `${day(iso)} ${time(iso)}` : time(iso);
  return (
    <>
      <EventNav eventId={event.id} title={event.title} />
      <div className="page-heading">
        <div>
          <span className="eyebrow">INSIGHTS · {event.title}</span>
          <h1>How the welcome is going.</h1>
          <p>
            Replies, arrivals, seating and invitation delivery. Select any bar
            or figure to open the guests behind it.
          </p>
        </div>
        <span className="live-label">Updates every 15 seconds</span>
      </div>

      <div className="insight-grid">
        <Panel
          id="responses"
          title="Replies by invitation"
          sub={
            r
              ? `${fmt(r.accepted + r.declined)} of ${fmt(s.active)} active invitations have replied${r.enabled ? '' : ' · online replies are switched off'}`
              : 'Responses could not be loaded'
          }
          link={{ href: to.responses(), label: 'Open responses' }}
        >
          {r && (
            <>
              <SegmentedBar
                name="Replies by invitation"
                parts={[
                  {
                    label: 'Accepted',
                    value: r.accepted,
                    color: series.one,
                    href: to.responses('yes'),
                  },
                  {
                    label: 'Declined',
                    value: r.declined,
                    color: series.two,
                    href: to.responses('no'),
                  },
                  {
                    label: 'Awaiting reply',
                    value: r.pending,
                    color: series.neutral,
                    ink: 'dark',
                    href: to.responses('pending'),
                  },
                ]}
              />
              <p className="insight-note">
                {fmt(r.peopleAttending)} people attending ·{' '}
                {fmt(r.peopleDeclined)} people declined
              </p>
              <DataTable
                head={['Reply', 'Invitations', 'People']}
                rows={[
                  ['Accepted', r.accepted, r.peopleAttending],
                  ['Declined', r.declined, r.peopleDeclined],
                  ['Awaiting reply', r.pending, '—'],
                ]}
              />
            </>
          )}
        </Panel>

        <Panel
          id="admissions"
          title="People admitted over time"
          sub={`${fmt(s.admitted)} of ${fmt(s.allowed)} allowed people admitted (${percent(s.admitted, s.allowed)}) · cumulative, in 15-minute steps`}
          link={{ href: to.guestList('arrived'), label: 'Arrived guests' }}
        >
          {s.timeline === null ? (
            <Unavailable />
          ) : timeline.length === 0 ? (
            <p className="muted chart-empty">
              The first admission will start this chart.
            </p>
          ) : (
            <>
              <LineChart
                label={`People admitted over time, ${fmt(s.admitted)} in total`}
                points={timeline.map((p) => ({ x: p.at, y: p.total }))}
                formatX={tick}
                tooltip={(i) => (
                  <>
                    <strong>{tick(timeline[i].at)}</strong>{' '}
                    {fmt(timeline[i].total)} admitted · +
                    {fmt(timeline[i].admitted)} in 15 min
                  </>
                )}
              />
              <DataTable
                head={['From', 'Admitted', 'Total so far']}
                rows={timeline.map((p) => [tick(p.at), p.admitted, p.total])}
              />
            </>
          )}
        </Panel>

        <Panel
          id="gates"
          title="Movements by gate"
          sub="People admitted, re-entering and leaving at each gate"
          link={{ href: to.activity, label: 'Recent gate activity' }}
        >
          {s.gates === null ? (
            <Unavailable />
          ) : s.gates.length === 0 ? (
            <p className="muted chart-empty">No gate movements yet.</p>
          ) : (
            <>
              <ul className="legend">
                {[
                  ['Admitted', series.one],
                  ['Re-entered', series.three],
                  ['Exited', series.two],
                ].map(([name, color]) => (
                  <li key={name}>
                    <i style={{ background: color }} aria-hidden="true" />
                    {name}
                  </li>
                ))}
              </ul>
              <BarList
                label="Movements by gate"
                rows={s.gates.map((g) => ({
                  label: g.gate,
                  href: to.activity,
                  values: [
                    { name: 'Admitted', value: g.entries, color: series.one },
                    {
                      name: 'Re-entered',
                      value: g.reentries,
                      color: series.three,
                    },
                    { name: 'Exited', value: g.exits, color: series.two },
                  ],
                }))}
              />
              <DataTable
                head={['Gate', 'Admitted', 'Re-entered', 'Exited']}
                rows={s.gates.map((g) => [
                  g.gate,
                  g.entries,
                  g.reentries,
                  g.exits,
                ])}
              />
            </>
          )}
        </Panel>

        <Panel
          id="delivery"
          title="Invitation delivery"
          sub="Latest message to each invitation, by channel"
          link={{ href: to.email, label: 'Email invitations' }}
        >
          {[
            ['Email', s.email, to.email],
            ['WhatsApp', s.whatsapp, to.whatsapp],
          ].map(([name, d, href]) => (
            <div className="delivery-row" key={name as string}>
              <h3>
                <Link href={href as string}>{name as string}</Link>
                {d && (d as Delivery).total > 0 && (
                  <small> · {fmt((d as Delivery).total)} invitations</small>
                )}
              </h3>
              {d === null ? (
                <p className="muted chart-empty">
                  {name === 'WhatsApp'
                    ? 'Delivery status needs the latest database update.'
                    : 'Email status could not be loaded.'}
                </p>
              ) : (d as Delivery).total === 0 ? (
                <p className="muted chart-empty">
                  Nothing sent by {(name as string).toLowerCase()} yet.{' '}
                  <Link className="text-button" href={href as string}>
                    Send invitations
                  </Link>
                </p>
              ) : (
                <SegmentedBar
                  name={`${name} delivery`}
                  parts={deliveryParts(d as Delivery, href as string)}
                />
              )}
            </div>
          ))}
          <DataTable
            head={['Channel', 'Delivered', 'Sent', 'Waiting', 'Failed']}
            rows={(
              [
                ['Email', s.email],
                ['WhatsApp', s.whatsapp],
              ] as const
            ).map(([n, d]) =>
              d
                ? [n, d.reached, d.sent, d.pending, d.failed]
                : [n, '—', '—', '—', '—'],
            )}
          />
        </Panel>

        <Panel
          id="seating"
          title="Seating and table fill"
          sub={`${fmt(s.seating.seated)} of ${fmt(s.active)} active invitations have a table (${percent(s.seating.seated, s.active)}) · ${fmt(s.seating.unseatedPeople)} people without one`}
          link={{ href: to.seating, label: 'Tables & seating' }}
        >
          <SegmentedBar
            name="Seating coverage"
            parts={[
              {
                label: 'With a table',
                value: s.seating.seated,
                color: series.one,
                href: to.seating,
              },
              {
                label: 'Without a table',
                value: s.seating.unseated,
                color: series.neutral,
                ink: 'dark',
                href: to.guestList('unseated'),
              },
            ]}
          />
          {s.seating.tables.length > 0 && (
            <>
              <h3 className="chart-sub">
                People per table
                <small> · green active, red revoked</small>
                {s.seating.managed && (
                  <small> · tick marks each managed table’s seats</small>
                )}
              </h3>
              <ColumnChart
                label="People per table"
                href={to.seating}
                columns={s.seating.tables.map((t) => ({
                  name: t.name,
                  value: t.people,
                  revoked: t.revoked,
                  capacity: t.capacity,
                }))}
              />
              <DataTable
                head={['Table', 'Active', 'Revoked', 'Seats']}
                rows={s.seating.tables.map((t) => [
                  t.name,
                  t.people,
                  t.revoked,
                  t.capacity ?? '—',
                ])}
              />
            </>
          )}
        </Panel>

        <Panel
          id="plus-ones"
          title="Invitation sizes"
          sub={`${fmt(s.plusOneHouseholds)} invitations welcome more than one person · ${fmt(s.plusOnePeople)} extra places`}
          link={{ href: to.guestList('plus-ones'), label: 'See them' }}
        >
          <SegmentedBar
            name="Invitation sizes"
            parts={[
              {
                label: 'For one person',
                value: s.active - s.plusOneHouseholds,
                color: series.three,
                href: to.guestList('active'),
              },
              {
                label: 'For two or more',
                value: s.plusOneHouseholds,
                color: series.one,
                href: to.guestList('plus-ones'),
              },
            ]}
          />
          {s.revoked > 0 && (
            <p className="insight-note">
              {fmt(s.revoked)} revoked invitations are left out of every chart
              except people per table, where they show in red.{' '}
              <Link className="text-button" href={to.guestList('revoked')}>
                See revoked
              </Link>
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}
