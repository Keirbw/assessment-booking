// Email 6: tells the client and the assessor that a booking has moved.
// The page writes the reschedule record first, then calls this with the booking id.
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

    // the newest reschedule record that has not been announced yet, and is recent
    const recs = await S.sb("booking_reschedules?booking_id=eq." + encodeURIComponent(id)
      + "&notified_at=is.null&order=created_at.desc&limit=1&select=*");
    const rec = recs[0];
    if (!rec) return S.reply(200, { ok: true, status: "nothing-to-send" });
    if (Date.now() - new Date(rec.created_at).getTime() > 30 * 60 * 1000) return S.reply(409, { ok: false, error: "Reschedule is not recent" });

    const slot = (await S.sb("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*"))[0];
    if (!slot) return S.reply(404, { ok: false, error: "Slot not found" });
    const assessors = await S.sb("assessors?select=*");
    const newA = S.effectiveAssessor(b, slot, assessors);
    const oldA = rec.old_assessor_id ? assessors.find(function (a) { return String(a.id) === String(rec.old_assessor_id); }) : null;

    const mails = S.composeReschedule(b, slot, newA, rec, oldA);
    const result = { client: "none", assessors: [] };

    if (mails.client) {
      try { await S.sendMail(mails.client); result.client = "sent"; }
      catch (e) { result.client = "error: " + String(e.message || e); }
    }
    // assessor emails respect the master switch (Keir's own copy always works)
    for (const m of mails.assessors) {
      const recipient = mails.assessorRecipients.find(function (a) { return a && a.email === m.to; });
      if (!S.assessorAllowed(recipient)) { result.assessors.push({ to: m.to, status: "skipped - assessor emails are switched off" }); continue; }
      try { await S.sendMail(m); result.assessors.push({ to: m.to, status: "sent" }); }
      catch (e) { result.assessors.push({ to: m.to, status: "error: " + String(e.message || e) }); }
    }

    await S.sb("booking_reschedules?id=eq." + encodeURIComponent(rec.id), "PATCH", { notified_at: new Date().toISOString() });
    return S.reply(200, Object.assign({ ok: true }, result));
  } catch (e) {
    return S.reply(500, { ok: false, error: String((e && e.message) || e) });
  }
};
