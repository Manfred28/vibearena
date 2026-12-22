/**
 * Remembers a guest's place in a running match across a page refresh or dropped connection.
 * Stored per tab, and only while the guest is away, so a duplicated tab can't share an identity.
 */
export interface RejoinSeat {
  room: string;
  password: string;
  playerName: string;
  peerId: string;
  savedAt: number;
}

const SEAT_KEY = "abyssal_hunter_rejoin_seat";
const SEAT_MAX_AGE_MS = 30_000;

export function saveRejoinSeat(seat: Omit<RejoinSeat, "savedAt">): void {
  try {
    window.sessionStorage.setItem(SEAT_KEY, JSON.stringify({ ...seat, savedAt: Date.now() }));
  } catch {
    // Ignore storage errors
  }
}

/** Returns the saved seat if it is still fresh, and forgets it either way. */
export function takeRejoinSeat(): RejoinSeat | null {
  try {
    const raw = window.sessionStorage.getItem(SEAT_KEY);
    window.sessionStorage.removeItem(SEAT_KEY);
    if (!raw) return null;
    const seat = JSON.parse(raw) as RejoinSeat;
    return Date.now() - seat.savedAt < SEAT_MAX_AGE_MS ? seat : null;
  } catch {
    return null;
  }
}
