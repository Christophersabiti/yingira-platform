'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';

/** Every organizer screen of one event, in the order an organizer works. */
export const eventSections = [
  { path: '', label: 'Overview' },
  { path: '/insights', label: 'Insights' },
  { path: '/guests', label: 'Guests & import' },
  { path: '/operations', label: 'Responses, seating & email' },
  { path: '/studio', label: 'Invitation Studio' },
  { path: '/whatsapp', label: 'WhatsApp' },
  { path: '/plan', label: 'Plan & budget' },
  { path: '/billing', label: 'Billing' },
] as const;

export function currentSection(pathname: string, eventId: string) {
  const rest = pathname.replace(`/events/${eventId}`, '').replace(/\/$/, '');
  return (
    eventSections.find((s) => s.path && rest.startsWith(s.path)) ??
    eventSections[0]
  );
}

/**
 * Breadcrumbs back to All events and the event, plus one row of links to every
 * other screen of the event. Shown at the top of every organizer event page.
 */
export function EventNav({
  eventId,
  title,
}: {
  eventId: string;
  title: string;
}) {
  const pathname = usePathname();
  const base = `/events/${eventId}`;
  const section = currentSection(pathname, eventId);
  return (
    <div className="event-nav">
      <nav aria-label="Breadcrumb">
        <ol className="crumbs">
          <li>
            <Link href="/dashboard">All events</Link>
          </li>
          <li>
            <ChevronRight size={13} aria-hidden="true" />
            {section.path ? (
              <Link href={base}>{title}</Link>
            ) : (
              <span aria-current="page">{title}</span>
            )}
          </li>
          {section.path && (
            <li>
              <ChevronRight size={13} aria-hidden="true" />
              <span aria-current="page">{section.label}</span>
            </li>
          )}
        </ol>
      </nav>
      <nav className="section-links" aria-label="Event sections">
        {eventSections.map((s) => (
          <Link
            key={s.path}
            href={base + s.path}
            aria-current={s === section ? 'page' : undefined}
          >
            {s.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
