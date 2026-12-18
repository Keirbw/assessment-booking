// Email 5: tells the assessor about a booking once it is approved (by Keir, or after 24 hours).
//
//   POST { "booking_id": "..." }   notify the assessor for that one booking (once only)
//   GET  ?sweep=1                  run the full check now: assessor notices and 5-day reminders
//   GET  ?sweep=1&dry=1            show what WOULD be sent, without sending anything
const S = require("./lib/shared.cjs");

exports.handler = async function (event) {
  try {
    const q = event.queryStringParameters || {};
    if (event.httpMethod === "GET") {
      if (!q.sweep) return S.reply(200, { ok: true, info: "Add ?sweep=1&dry=1 to preview what would be sent." });
      // This address is public, so it reports outcomes only. Client names and subject lines are removed.
      const full = await S.sweep(!!q.dry);
      const strip = function (list) {
        return (list || []).map(function (x) { return { status: x.status, reason: x.reason }; });
      };
      return S.reply(200, { ok: true, result: { assessorNotices: strip(full.assessorNotices), reminders: strip(full.reminders), note: full.note } });
    }
    if (event.httpMethod !== "POST") return S.reply(405, { ok: false, error: "GET or POST only" });

    let body = {};
    try { body = JSON.parse(event.body || "{}"); } catch (e) { return S.reply(400, { ok: false, error: "Bad request" }); }
    const id = String(body.booking_id || "").trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return S.reply(400, { ok: false, error: "Bad booking id" });

    const b = (await S.sb("bookings?id=eq." + encodeURIComponent(id) + "&select=*"))[0];
    if (!b) return S.reply(404, { ok: false, error: "Booking not found" });
    if (b.assessor_notified_at) return S.reply(200, { ok: true, status: "already-sent" });
    if (b.status !== "approved" && b.status !== "taken_over") return S.reply(409, { ok: false, error: "Booking is not approved yet" });
    const reassigned = body.reassigned === true;
    const ageMs = Date.now() - new Date(b.created_at).getTime();
    // an allocation by Keir can happen on an older booking; a plain notice cannot be used to re-send old ones
    if (!reassigned && ageMs > 3 * 86400000) return S.reply(409, { ok: false, error: "Booking is too old" });

    const assessors = await S.sb("assessors?select=*");
    return S.reply(200, Object.assign({ ok: true }, await S.notifyAssessor(b, assessors, false, reassigned)));
  } catch (e) {
    return S.reply(500, { ok: false, error: String((e && e.message) || e) });
  }
};
