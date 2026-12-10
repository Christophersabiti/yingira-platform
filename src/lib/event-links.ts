/** Filters the event workspace guest list understands (`?show=`). */
export const guestViews = {
  all: 'All invitations',
  active: 'Active invitations',
  revoked: 'Revoked',
  arrived: 'Arrived',
  waiting: 'Not arrived yet',
  unseated: 'Without a table',
  'plus-ones': 'Invitations for 2 or more',
} as const;
export type GuestView = keyof typeof guestViews;
export const isGuestView = (v: string | null | undefined): v is GuestView =>
  !!v && Object.hasOwn(guestViews, v);

export type ResponseFilter = 'all' | 'pending' | 'yes' | 'no';
export type OperationsTab = 'responses' | 'seating' | 'communication';

/** Every place a scorecard or chart can send an organizer. */
export function eventLinks(eventId: string) {
  const base = `/events/${eventId}`;
  return {
    overview: base,
    guestList: (show: GuestView) => `${base}?show=${show}#guest-list` as const,
    activity: `${base}?tab=activity#guest-list`,
    guests: (status?: 'active' | 'revoked') =>
      status ? `${base}/guests?status=${status}` : `${base}/guests`,
    responses: (filter: ResponseFilter = 'all') =>
      `${base}/operations?tab=responses&filter=${filter}`,
    seating: `${base}/operations?tab=seating`,
    email: `${base}/operations?tab=communication`,
    whatsapp: `${base}/whatsapp`,
    insights: (section?: string) =>
      section ? `${base}/insights#${section}` : `${base}/insights`,
  };
}
