import { z } from 'zod';
import { boundedBody, planningDb, requireOrigin } from '@/server/planning';
const body = z.object({
  eventId: z.string().uuid(),
  guestId: z.string().uuid(),
});
const safeMessages = [
  'This guest has gate activity and cannot be deleted. Revoke the invitation instead.',
  'A message to this guest is still sending. Try again in a few minutes.',
  'Guest not found. Refresh the guest list.',
  'This event is closed. Guests cannot be deleted.',
  'Too many requests. Try again shortly.',
];
// Permanently deletes a guest who was never admitted. The database refuses
// guests with any gate activity.
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    const { eventId, guestId } = body.parse(
      JSON.parse((await boundedBody(request, 4000)).toString()),
    );
    const db = await planningDb(eventId);
    const result = await db.rpc('yingira_delete_guest', {
      p_event_id: eventId,
      p_guest_id: guestId,
    });
    if (result.error)
      throw Error(
        safeMessages.includes(result.error.message)
          ? result.error.message
          : 'Unable to delete this guest. Refresh and try again.',
      );
    return Response.json(result.data, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error ? error.message : 'Unable to delete guest',
      },
      { status: 400 },
    );
  }
}
