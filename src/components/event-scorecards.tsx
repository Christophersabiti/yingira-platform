import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { fmt, percent, type EventInsights } from '@/lib/insights';
import { eventLinks } from '@/lib/event-links';

type Card = {
  label: string;
  value: string;
  note: string;
  href: string;
};

function CardLink({ card }: { card: Card }) {
  return (
    <Link className="metric metric-link" href={card.href}>
      <span>
        {card.label}
        <ArrowUpRight size={13} aria-hidden="true" />
      </span>
      <strong>{card.value}</strong>
      <small>{card.note}</small>
    </Link>
  );
}

/** Event workspace headline numbers; every card opens its detail view. */
export function EventScorecards({
  eventId,
  insights: s,
}: {
  eventId: string;
  insights: EventInsights;
}) {
  const to = eventLinks(eventId);
  const r = s.responses;
  const sent = (s.email?.total ?? 0) + (s.whatsapp?.total ?? 0);
  const entries = s.gates?.reduce((n, g) => n + g.entries + g.reentries, 0);
  const primary: Card[] = [
    {
      label: 'Invitations',
      value: fmt(s.invitations),
      note: s.revoked
        ? `${fmt(s.active)} active · ${fmt(s.revoked)} revoked`
        : 'Individual invitation groups',
      href: to.guestList('all'),
    },
    {
      label: 'Allowed people',
      value: fmt(s.allowed),
      note: 'Across active invitations',
      href: to.guestList('active'),
    },
    {
      label: 'People admitted',
      value: fmt(s.admitted),
      note: `${fmt(s.householdsArrived)} invitations arrived · ${fmt(s.householdsWaiting)} to come`,
      href: to.guestList('arrived'),
    },
    {
      label: 'Estimated inside',
      value: fmt(s.inside),
      note:
        entries !== undefined && s.exits !== null
          ? `${fmt(entries)} entries · ${fmt(s.exits)} exits`
          : 'Entries minus exits',
      href: to.activity,
    },
  ];
  const secondary: Card[] = [
    {
      label: 'Admission rate',
      value: percent(s.admitted, s.allowed),
      note: 'People admitted ÷ allowed people',
      href: to.insights('admissions'),
    },
    {
      label: 'Revoked',
      value: fmt(s.revoked),
      note: 'Invitations that cannot be used at the gate',
      href: to.guestList('revoked'),
    },
    {
      label: 'Accepted',
      value: r ? fmt(r.accepted) : '—',
      note: r
        ? `${fmt(r.peopleAttending)} people attending`
        : 'Responses unavailable',
      href: to.responses('yes'),
    },
    {
      label: 'Declined',
      value: r ? fmt(r.declined) : '—',
      note: r ? `${fmt(r.peopleDeclined)} people declined` : '',
      href: to.responses('no'),
    },
    {
      label: 'Awaiting reply',
      value: r ? fmt(r.pending) : '—',
      note: r
        ? r.enabled
          ? `${percent(r.pending, s.active)} of active invitations`
          : 'Online replies are switched off'
        : '',
      href: to.responses('pending'),
    },
    {
      label: 'Seating coverage',
      value: percent(s.seating.seated, s.active),
      note: `${fmt(s.seating.seated)} with a table · ${fmt(s.seating.unseated)} without`,
      href: to.guestList('unseated'),
    },
    {
      label: 'Invitations delivered',
      value: sent && s.reached !== null ? percent(s.reached, s.active) : '—',
      note: sent
        ? `${fmt(s.reached ?? 0)} of ${fmt(s.active)} confirmed by email or WhatsApp`
        : 'No email or WhatsApp sends yet',
      href: to.insights('delivery'),
    },
    {
      label: 'Plus-ones',
      value: fmt(s.plusOnePeople),
      note: `Extra places on ${fmt(s.plusOneHouseholds)} invitations`,
      href: to.guestList('plus-ones'),
    },
  ];
  return (
    <section className="scorecards" aria-label="Event at a glance">
      <div className="metrics">
        {primary.map((c) => (
          <CardLink key={c.label} card={c} />
        ))}
      </div>
      <div className="metrics compact">
        {secondary.map((c) => (
          <CardLink key={c.label} card={c} />
        ))}
      </div>
      <p className="scorecards-foot">
        <Link className="text-button" href={to.insights()}>
          Open the insights dashboard <ArrowUpRight size={14} />
        </Link>
      </p>
    </section>
  );
}
