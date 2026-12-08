// Streaming responses as NDJSON: one JSON object per line, sent as soon as it's ready.
// That's how the page shows "Summarizing part 3 of 5…" live, and chat answers word by word.
// (Server-Sent Events is a similar format, but the browser's EventSource only supports
// GET requests, and we need to POST the file.)
import type { Response } from 'express';

/**
 * Start an NDJSON stream response and return a function that sends one event.
 * After this, the status is 200: errors must be sent as events too.
 */
export function startNdjson<Event>(res: Response): (event: Event) => void {
  res.status(200).set({
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform', // don't let proxies buffer or compress it
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  return (event) => res.write(JSON.stringify(event) + '\n');
}
