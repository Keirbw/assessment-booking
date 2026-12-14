// Email 1 / 3: the confirmation sent to the client the moment they book.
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
    // only freshly made bookings, so this cannot be used to re-send old emails
    const ageMs = Date.now() - new Date(b.created_at).getTime();
    if (!(ageMs >= 0 && ageMs < 15 * 60 * 1000)) return S.reply(409, { ok: false, error: "Booking is not new" });
    if (!b.client_email) return S.reply(422, { ok: false, error: "No client email" });

    const slot = (await S.sb("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*"))[0];
    if (!slot) return S.reply(404, { ok: false, error: "Slot not found" });
    const assessor = (await S.sb("assessors?id=eq." + encodeURIComponent(slot.assessor_id) + "&select=*"))[0] || {};

    const out = await S.sendMail(S.composeClient(b, slot, assessor));

    // Alert Keir that a booking has been made. A failure here never affects the client's email.
    let alert = "sent";
    try {
      const keir = (await S.sb("assessors?first_name=eq.Keir&select=*"))[0];
      await S.sendMail(S.composeKeirAlert(b, slot, assessor, keir && keir.private_token));
    } catch (e) {
      alert = "error: " + String((e && e.message) || e);
      console.log("send-booking-email: alert to Keir failed", alert);
    }
    return S.reply(200, { ok: true, id: out.id, alert: alert });
  } catch (e) {
    return S.reply(500, { ok: false, error: String((e && e.message) || e) });
  }
};
