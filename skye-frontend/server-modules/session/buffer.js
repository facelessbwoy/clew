/**
 * Per-session stdout/stderr event ring buffer for reattach replay.
 *
 * Every envelope the server broadcasts to a session's sockets is stored here
 * with its monotonic `seq`. A browser that reloads or loses its connection
 * reconnects with `lastSeq` and receives exactly the events it missed.
 * Bounded by both event count and approximate bytes so long sessions cannot
 * grow memory without limit.
 */
'use strict';

function createEventBuffer({ maxEvents = 5000, maxBytes = 8 * 1024 * 1024 } = {}) {
  const events = [];
  let bytes = 0;

  const sizeOf = (envelope) => (
    typeof envelope?.data === 'string' ? envelope.data.length : 0
  ) + 96; // JSON envelope overhead estimate

  return {
    push(envelope) {
      const size = sizeOf(envelope);
      events.push(envelope);
      bytes += size;
      while (events.length > maxEvents || bytes > maxBytes) {
        const dropped = events.shift();
        if (!dropped) break;
        bytes -= sizeOf(dropped);
      }
    },

    /** Envelopes with seq strictly greater than the given value. */
    since(seq) {
      const from = Number.isFinite(seq) ? seq : -1;
      return events.filter((env) => (Number(env.seq) || 0) > from);
    },

    get firstSeq() {
      return events.length > 0 ? events[0].seq : Infinity;
    },
    get length() {
      return events.length;
    },
    get byteSize() {
      return bytes;
    },
    clear() {
      events.length = 0;
      bytes = 0;
    },
  };
}

module.exports = { createEventBuffer };
