// Email 8: a booking has been cancelled by Keir in Phase 3.
// Emails the client, Keir and the assessor who currently holds the booking, once only.
const S = require("./lib/shared.cjs");

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") return S.reply(405, { ok: false, error: "POST only" });
  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (e) { return S.reply(400, { ok: false, error: "Bad request" }); }
  const id = String(body.booking_id || "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return S.reply(400, { ok: false, error: "Bad booking id" });

  try {
    const b = (await S.sb("bookings?id=eq." + encodeURIComponent(id) + "&select=*"))[0];
    if (!b) return S.reply(404, { ok: false, error: "Booking not found" });
    if (b.status !== "cancelled") return S.reply(409, { ok: false, error: "Booking is not cancelled" });
    if (b.cancel_notified_at) return S.reply(200, { ok: true, status: "already-sent" });

    const slot = (await S.sb("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*"))[0];
    if (!slot) return S.reply(404, { ok: false, error: "Slot not found" });
    const assessors = await S.sb("assessors?select=*");
    // a booking that was allocated to someone else belongs to them now
    const holder = S.effectiveAssessor(Object.assign({}, b, { status: b.taken_over_by ? "taken_over" : b.status }), slot, assessors);

    const mails = S.composeCancellation(b, slot, holder, !!b.slot_released);
    const result = { client: "none (no client email on the booking)", keir: "", assessor: "none (Keir, or no email saved)" };
    if (mails.client) {
      try { await S.sendMail(mails.client); result.client = "sent"; } catch (e) { result.client = "error: " + String(e.message || e); }
    }
    try { await S.sendMail(mails.keir); result.keir = "sent"; } catch (e) { result.keir = "error: " + String(e.message || e); }
    if (mails.assessor) {
      try { await S.sendMail(S.withCopy(mails.assessor)); result.assessor = "sent"; } catch (e) { result.assessor = "error: " + String(e.message || e); }
    }
    await S.sb("bookings?id=eq." + encodeURIComponent(id), "PATCH", { cancel_notified_at: new Date().toISOString() });
    console.log("send-cancellation", id, JSON.stringify(result));
    return S.reply(200, Object.assign({ ok: true }, result));
  } catch (e) {
    console.log("send-cancellation failed", String((e && e.message) || e));
    return S.reply(500, { ok: false, error: String((e && e.message) || e) });
  }
};
