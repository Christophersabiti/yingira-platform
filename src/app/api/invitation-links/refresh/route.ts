import { z } from 'zod';
import { boundedBody, planningDb, requireOrigin } from '@/server/planning';
import {
  regenerateShareLinks,
  staleShareLinks,
} from '@/server/invitation-links';
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('check'), eventId: z.string().uuid() }),
  z.object({
    action: z.literal('regenerate'),
    eventId: z.string().uuid(),
    guestIds: z.array(z.string().uuid()).min(1).max(5000),
  }),
]);
// Finds guest URLs that still carry an old name, and regenerates them. Old
// URLs keep working and redirect; QR codes and tokens are not changed.
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    const input = body.parse(
      JSON.parse((await boundedBody(request, 250000)).toString()),
    );
    const db = await planningDb(input.eventId);
    const result =
      input.action === 'check'
        ? { stale: await staleShareLinks(db, input.eventId) }
        : {
            links: await regenerateShareLinks(db, input.eventId, [
              ...new Set(input.guestIds),
            ]),
          };
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to refresh guest URLs',
      },
      { status: 400 },
    );
  }
}
