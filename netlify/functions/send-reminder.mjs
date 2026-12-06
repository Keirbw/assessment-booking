// Runs by itself every 15 minutes (Netlify "scheduled function").
// It sends:
//   - the assessor notice, for bookings that are now approved (by Keir, or after 24 hours)
//   - the 5-day reminder to Keir's clients
// Each email is sent once only: the booking is stamped after it goes.
import S from "./lib/shared.cjs";

export default async () => {
  try {
    const result = await S.sweep(false);
    return new Response(JSON.stringify(result), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String((e && e.message) || e) }), { status: 500 });
  }
};

export const config = { schedule: "*/15 * * * *" };
