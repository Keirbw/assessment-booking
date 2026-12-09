// Email 6: tells the client and the assessor that a booking has moved.
// The page writes the reschedule record first, then calls this with the booking id.
// Each reschedule is emailed once only: it is stamped "notified" afterwards.
//
// Assessor emails go to the assessor's own address, with a hidden copy to keir@dyslexiauk.co.uk.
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

    // the newest reschedule of this booking that has not been announced yet
    const recs = await S.sb("booking_reschedules?booking_id=eq." + encodeURIComponent(id)
      + "&notified_at=is.null&order=created_at.desc&limit=1&select=*");
    const rec = recs[0];
    if (!rec) return S.reply(200, { ok: true, status: "nothing-to-send" });

    const slot = (await S.sb("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*"))[0];
    if (!slot) return S.reply(404, { ok: false, error: "Slot not found" });
    const assessors = await S.sb("assessors?select=*");

    const realEmail = {};
    assessors.forEach(function (a) { realEmail[a.id] = a.email; });

    const newA = S.effectiveAssessor(b, slot, assessors);
    const oldA = rec.old_assessor_id ? assessors.find(function (a) { return String(a.id) === String(rec.old_assessor_id); }) : null;

    const mails = S.composeReschedule(b, slot, newA, rec, oldA);
    const result = { client: "none (no client email on the booking)", assessors: [] };

    if (mails.client) {
      try { await S.sendMail(mails.client); result.client = "sent"; }
      catch (e) { result.client = "error: " + String(e.message || e); }
    }
    for (let i = 0; i < mails.assessors.length; i++) {
      let m = mails.assessors[i];
      const who = mails.assessorRecipients[i];
      if (who && realEmail[who.id]) {
        m.to = realEmail[who.id];
        m = S.withCopy(m);
      } else {
        result.assessors.push({ status: "skipped - no email address saved for " + (who ? who.first_name : "this assessor") });
        continue;
      }
      try { await S.sendMail(m); result.assessors.push({ to: m.to, status: "sent" }); }
      catch (e) { result.assessors.push({ to: m.to, status: "error: " + String(e.message || e) }); }
    }

    // stamp this reschedule, and any older unannounced ones for the same booking, so nothing is sent twice
    await S.sb("booking_reschedules?booking_id=eq." + encodeURIComponent(id) + "&notified_at=is.null", "PATCH", { notified_at: new Date().toISOString() });
    console.log("send-reschedule", id, JSON.stringify(result));
    return S.reply(200, Object.assign({ ok: true }, result));
  } catch (e) {
    console.log("send-reschedule failed", String((e && e.message) || e));
    return S.reply(500, { ok: false, error: String((e && e.message) || e) });
  }
};
