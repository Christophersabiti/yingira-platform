import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  offlineMessage,
  planningCall,
  unreachableMessage,
} from '../../src/lib/planning';

afterEach(() => vi.unstubAllGlobals());

describe('planningCall network failures', () => {
  it('explains when the browser is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    await expect(planningCall({ action: 'state' })).rejects.toThrow(
      offlineMessage,
    );
  });

  it('explains when the server cannot be reached while online', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    await expect(planningCall({ action: 'state' })).rejects.toThrow(
      unreachableMessage,
    );
  });

  it('keeps the server message for rejected saves', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { message: 'Guest changed. Refresh before editing.' },
            { status: 400 },
          ),
        ),
    );
    await expect(planningCall({ action: 'save_guest' })).rejects.toThrow(
      'Guest changed. Refresh before editing.',
    );
  });

  it('falls back to a readable message for non-JSON error pages', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('<html>Bad gateway</html>', { status: 502 }),
        ),
    );
    await expect(planningCall({ action: 'save_guest' })).rejects.toThrow(
      'Unable to save. Try again.',
    );
  });
});
