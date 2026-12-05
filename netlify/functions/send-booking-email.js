// Sends the booking-confirmation email through Resend.
// The Resend key is read from the Netlify environment variable RESEND_API_KEY.
// It is never written in this file and never reaches a visitor's browser.

const SUPABASE_URL = "https://ngfveefiygntncpltpmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_L7F4e7RDA-AMRvVm-XOVfA_vWkWEm-J";
const SEND_FROM_ADDRESS = "info@assessmentbooking.co.uk";

const LINKS = {
  child:   "https://www.cognitoforms.com/keirwilliams1/childvisualpreassessmentquestionnaire",
  parent:  "https://www.cognitoforms.com/KeirWilliams1/KentDyslexiaPreassessmentQuestionnaireForCompletionByParentguardian",
  school:  "https://www.cognitoforms.com/KeirWilliams1/KentDyslexiaPreassessmentQuestionnaireForCompletionBySENCOTeacher",
  payment: "https://www.cognitoforms.com/KeirWilliams1/PaymentInformation",
  adult:   "https://www.cognitoforms.com/KeirWilliams1/DyslexiaUKAdultBackgroundQuestionnaire",
  docs:    "https://www.kentdyslexia.co.uk/kent-dyslexia-documents/"
};

// Keir's assessments that get the questionnaire email
const KEIR_QUESTIONNAIRE_TYPES = [
  "Express Dyslexia Assessment",
  "Remote Dyslexia Assessment",
  "Home based Assessment",
  "Dyslexia Assessment/Dyscalculia Screener"
];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function longDate(ymd) {
  const p = String(ymd).slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return DAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONS[d.getUTCMonth()] + " " + d.getUTCFullYear();
}
function shortDate(ymd) {
  const p = String(ymd).slice(0, 10).split("-").map(Number);
  return p[2] + " " + MONS[p[1] - 1].slice(0, 3) + " " + p[0];
}
function clock(t) {
  const p = String(t).slice(0, 5).split(":").map(Number);
  const h12 = (p[0] % 12) || 12;
  return h12 + (p[1] ? ":" + String(p[1]).padStart(2, "0") : "") + (p[0] < 12 ? "am" : "pm");
}
function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function pick(details, re) {
  const m = re.exec(details || "");
  return m ? m[1].trim() : "";
}

// ---- builds the message for one booking ----
function compose(b, slot, assessor) {
  const details = b.combined_details || "";
  const type = b.assessment_type || "";
  const assessorName = (assessor && assessor.first_name) || "";
  const isKeir = assessorName === "Keir";
  const firstName = String(b.client_name || "").trim().split(/\s+/)[0] || "";

  const subs = pick(details, /Assessment\(s\): ([^|]+)/);
  const delivery = pick(details, /Delivery: ([^|]+)/);
  let assessmentName = type;
  if (subs) {
    assessmentName = subs + " Assessment" + (delivery
      ? (/canterbury/i.test(delivery) ? " (face to face in Canterbury)" : " (remote)") : "");
  }

  const when = longDate(slot.date) + " at " + clock(slot.start_time);

  // who it comes from
  const kentBrand = isKeir && type !== "Express Dyslexia Assessment";
  const brand = kentBrand ? "Kent Dyslexia" : "Dyslexia UK";
  const from = "Keir, " + brand + " <" + SEND_FROM_ADDRESS + ">";
  const replyTo = kentBrand ? "kentdyslexia@assessmentbooking.co.uk" : "dyslexiauk@assessmentbooking.co.uk";
  const signoff = ["Kind regards,", "Keir", brand];

  // paragraphs: { t: text } or { list: [[label, url, note]] } or { b: bold text } or { link: [label, url] }
  const parts = [];
  let subject;

  const keirQuestionnaires = isKeir && KEIR_QUESTIONNAIRE_TYPES.indexOf(type) !== -1;

  if (!keirQuestionnaires) {
    subject = "Your assessment is booked \u2013 " + shortDate(slot.date);
    parts.push({ t: "Thank you for your booking." });
    if (isKeir) {
      parts.push({ t: "Your " + assessmentName + " is booked for " + when + "." });
    } else {
      parts.push({ t: "Your " + assessmentName + " is booked for " + when + " with " + assessorName
        + ", who will be in touch over the next two days with further information." });
    }
    parts.push({ t: "If you have any questions in the meantime, please just reply to this email." });
  } else {
    subject = "Your booking and pre-assessment questionnaires";
    const age = (details.split(" | ")[0] || "");
    const isChild = /^(Primary|Secondary)/i.test(age);
    const isRemote = type === "Express Dyslexia Assessment" || type === "Remote Dyslexia Assessment" || /remote/i.test(delivery);

    parts.push({ t: "Thank you for your booking for " + assessmentName + " on " + when + "." });
    parts.push({ t: "Please complete and return the background questionnaires and complete the payment." });
    if (isChild) {
      parts.push({ b: "Click below to access the questionnaires for under 18 year olds:" });
      parts.push({ list: [
        ["Child visual questions", LINKS.child, " \u2013 to be completed by the child being assessed"],
        ["Parent questionnaire", LINKS.parent, " \u2013 to be completed by the parent/carer of the child being assessed"],
        ["School questionnaire", LINKS.school, " \u2013 to be completed by the child\u2019s SENCO or class teacher. Please forward this link to the school"],
        ["Payment details", LINKS.payment, ""]
      ] });
    } else {
      parts.push({ b: "Click below to access the questionnaires for aged 18+:" });
      parts.push({ list: [
        ["Adult questionnaire", LINKS.adult, ""],
        ["Payment details", LINKS.payment, ""]
      ] });
    }
    parts.push({ link: ["Or: Click here to download the payment details and background questionnaires.", LINKS.docs] });
    if (isRemote) {
      parts.push({ b: "We will use Google Meet for the assessment. A meeting link will be sent to you prior to the assessment." });
      parts.push({ b: "Please be aware that a laptop or large tablet will be required for the assessment (a phone screen is too small). Please have a pen and lined paper to hand and if glasses / coloured overlays are used, also have these available." });
    }
    parts.push({ t: "Please do not hesitate to contact me if you have any queries prior to the Assessment / Screener and I look forward to seeing you soon." });
  }

  // render
  const greeting = "Dear " + (firstName || "client") + ",";
  let html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#16233A;max-width:620px">';
  let text = greeting + "\n\n";
  html += "<p>" + esc(greeting) + "</p>";
  parts.forEach(function (p) {
    if (p.t) { html += "<p>" + esc(p.t) + "</p>"; text += p.t + "\n\n"; }
    else if (p.b) { html += "<p><strong>" + esc(p.b) + "</strong></p>"; text += p.b + "\n\n"; }
    else if (p.link) {
      html += '<p><a href="' + esc(p.link[1]) + '">' + esc(p.link[0]) + "</a></p>";
      text += p.link[0] + " " + p.link[1] + "\n\n";
    } else if (p.list) {
      html += '<ul style="padding-left:20px">';
      p.list.forEach(function (it) {
        html += '<li style="margin-bottom:6px"><a href="' + esc(it[1]) + '">' + esc(it[0]) + "</a>" + esc(it[2]) + "</li>";
        text += "- " + it[0] + it[2] + ": " + it[1] + "\n";
      });
      html += "</ul>";
      text += "\n";
    }
  });
  html += "<p>" + signoff.map(esc).join("<br>") + "</p></div>";
  text += signoff.join("\n") + "\n";

  return { from: from, reply_to: replyTo, to: b.client_email, subject: subject, html: html, text: text };
}

async function sbGet(path) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, { headers: { apikey: SUPABASE_KEY } });
  if (!res.ok) throw new Error("Database read failed (" + res.status + ")");
  return res.json();
}

function reply(code, obj) {
  return { statusCode: code, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) };
}

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") return reply(405, { ok: false, error: "POST only" });
  const key = process.env.RESEND_API_KEY;
  if (!key) return reply(500, { ok: false, error: "RESEND_API_KEY is not set in Netlify" });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (e) { return reply(400, { ok: false, error: "Bad request" }); }
  const id = String(body.booking_id || "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return reply(400, { ok: false, error: "Bad booking id" });

  try {
    const bookings = await sbGet("bookings?id=eq." + encodeURIComponent(id) + "&select=*");
    const b = bookings[0];
    if (!b) return reply(404, { ok: false, error: "Booking not found" });

    // only freshly made bookings, so this cannot be used to re-send old emails
    const ageMs = Date.now() - new Date(b.created_at).getTime();
    if (!(ageMs >= 0 && ageMs < 15 * 60 * 1000)) return reply(409, { ok: false, error: "Booking is not new" });
    if (!b.client_email) return reply(422, { ok: false, error: "No client email" });

    const slots = await sbGet("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*");
    const slot = slots[0];
    if (!slot) return reply(404, { ok: false, error: "Slot not found" });
    const assessors = await sbGet("assessors?id=eq." + encodeURIComponent(slot.assessor_id) + "&select=first_name");
    const assessor = assessors[0] || {};

    const mail = compose(b, slot, assessor);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(mail)
    });
    const out = await res.json().catch(function () { return {}; });
    if (!res.ok) return reply(502, { ok: false, error: "Resend refused it", detail: out });
    return reply(200, { ok: true, id: out.id });
  } catch (e) {
    return reply(500, { ok: false, error: String(e && e.message || e) });
  }
};

exports.compose = compose;
