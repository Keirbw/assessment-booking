"use strict";
// Shared code for all the booking emails.
// The Resend key is read from the Netlify environment variable RESEND_API_KEY.
// It is never written in any file and never reaches a visitor's browser.

const SUPABASE_URL = "https://ngfveefiygntncpltpmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_L7F4e7RDA-AMRvVm-XOVfA_vWkWEm-J";
// These functions run on the server, never in a browser, so they read the database with the
// service key. That key is stored in Netlify as SUPABASE_SERVICE_KEY with "Contains secret values"
// ticked, and it is never written in this file. The public key above is only the fallback, so
// nothing breaks if the variable goes missing; without it, however, these functions stop working
// once row-level security is switched on.
function serviceKey() {
  // tolerate a pasted value with stray spaces, line breaks or quotes around it
  return String(process.env.SUPABASE_SERVICE_KEY || "").replace(/^["'\s]+|["'\s]+$/g, "");
}
function dbHeaders(key) {
  const h = { apikey: key };
  // Only the older JWT-style keys (they start "eyJ") go in an Authorization header.
  // The newer sb_secret_ / sb_publishable_ keys are not JWTs and are refused if sent that way.
  if (/^eyJ/.test(key)) h.Authorization = "Bearer " + key;
  return h;
}
const FROM_ADDRESS = "info@assessmentbooking.co.uk";
const MEET_LINK = "https://meet.google.com/wrj-gpio-vbh";   // Keir's remote assessments only

const LINKS = {
  child:   "https://www.cognitoforms.com/keirwilliams1/childvisualpreassessmentquestionnaire",
  parent:  "https://www.cognitoforms.com/KeirWilliams1/KentDyslexiaPreassessmentQuestionnaireForCompletionByParentguardian",
  school:  "https://www.cognitoforms.com/KeirWilliams1/KentDyslexiaPreassessmentQuestionnaireForCompletionBySENCOTeacher",
  payment: "https://www.cognitoforms.com/KeirWilliams1/PaymentInformation",
  adult:   "https://www.cognitoforms.com/KeirWilliams1/DyslexiaUKAdultBackgroundQuestionnaire",
  docs:    "https://www.kentdyslexia.co.uk/kent-dyslexia-documents/"
};

const EXPRESS = "Express Dyslexia Assessment";
const REMOTE_DYSLEXIA = "Remote Dyslexia Assessment";
const HOME = "Home based Assessment";
const NAOMI_TYPES = ["Remote ADHD/DCD Assessment", "Dyscalculia Assessment"];
// Keir's assessments that get the questionnaire email
const KEIR_QUESTIONNAIRE_TYPES = [EXPRESS, REMOTE_DYSLEXIA, HOME, "Dyslexia Assessment/Dyscalculia Screener"];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/* ---------------- small helpers ---------------- */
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
function hhmm(t) { return String(t || "").slice(0, 5); }
function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function pick(details, re) { const m = re.exec(details || ""); return m ? m[1].trim() : ""; }
function addDaysYmd(ymd, n) {
  const p = String(ymd).slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.toISOString().slice(0, 10);
}

/* ---------------- UK time ---------------- */
function londonParts(ms) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const parts = f.formatToParts(new Date(ms));
  const g = function (t) { return Number(parts.find(function (p) { return p.type === t; }).value); };
  return { y: g("year"), m: g("month"), d: g("day"), hh: g("hour") % 24, mm: g("minute"), ss: g("second") };
}
function londonNow(ms) {
  const p = londonParts(ms == null ? Date.now() : ms);
  return { ymd: p.y + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0"), hour: p.hh };
}
function londonToUtcMs(ymd, time) {
  const a = String(ymd).slice(0, 10).split("-").map(Number);
  const t = hhmm(time).split(":").map(Number);
  const guess = Date.UTC(a[0], a[1] - 1, a[2], t[0], t[1]);
  function offset(utcMs) {
    const p = londonParts(utcMs);
    return (Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - utcMs) / 60000;
  }
  let ms = guess - offset(guess) * 60000;
  ms = guess - offset(ms) * 60000;
  return ms;
}

/* ---------------- calendar file (.ics) ---------------- */
function icsStamp(ms) { return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); }
function icsText(s) { return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function icsFold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 73) { out.push(rest.slice(0, 73)); rest = " " + rest.slice(73); }
  out.push(rest);
  return out.join("\r\n");
}
function buildIcs(d, b, slot, method) {
  const startMs = londonToUtcMs(slot.date, slot.start_time);
  const endMs = londonToUtcMs(slot.date, slot.end_time);
  const desc = [
    "Client: " + (b.client_name || ""),
    b.client_email ? "Email: " + b.client_email : "",
    b.client_phone ? "Phone: " + b.client_phone : "",
    b.dob ? "Person assessed: " + b.dob : "",
    d.assessmentName ? "Assessment: " + d.assessmentName : "",
    d.meet ? "Google Meet: " + MEET_LINK : ""
  ].filter(Boolean).join("\n");
  const location = b.client_address ? b.client_address : (d.meet ? MEET_LINK : (d.delivery || ""));
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Assessment Booking//EN", "CALSCALE:GREGORIAN",
    // METHOD:REQUEST is what makes Gmail and Outlook offer "Add to calendar" instead of a download.
    // PUBLISH is right for the assessor's own copy, REQUEST for the client who is being invited.
    "METHOD:" + (method || "PUBLISH"),
    "BEGIN:VEVENT",
    "UID:booking-" + b.id + "@assessmentbooking.co.uk",
    "DTSTAMP:" + icsStamp(Date.now()),
    "DTSTART:" + icsStamp(startMs),
    "DTEND:" + icsStamp(endMs),
    "SEQUENCE:" + (Number(b.reschedule_count) || 0),
    "SUMMARY:" + icsText(d.type ? d.type + " \u2013 " + (b.dob || b.client_name || "client") : "Assessment \u2013 " + (b.client_name || "client")),
    "DESCRIPTION:" + icsText(desc),
    location ? "LOCATION:" + icsText(location) : "",
    "STATUS:" + (method === "CANCEL" ? "CANCELLED" : "CONFIRMED"),
    "END:VEVENT", "END:VCALENDAR"
  ].filter(Boolean);
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
function icsAttachment(d, b, slot, method) {
  return [{
    filename: "invite.ics",
    content: Buffer.from(buildIcs(d, b, slot, method), "utf8").toString("base64"),
    // the file is named .ics and the type is text/calendar: the two things services look at
    content_type: "text/calendar; charset=utf-8; method=" + (method || "PUBLISH")
  }];
}

/* ---------------- database + email ---------------- */
async function sb(path, method, body) {
  const extra = {};
  if (body !== undefined) { extra["Content-Type"] = "application/json"; extra.Prefer = "return=minimal"; }
  function attempt(key) {
    const opts = { method: method || "GET", headers: Object.assign({}, dbHeaders(key), extra) };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(SUPABASE_URL + "/rest/v1/" + path, opts);
  }
  const sk = serviceKey();
  let res = await attempt(sk || SUPABASE_KEY);
  if (sk && (res.status === 401 || res.status === 403)) {
    // The service key was refused. Fall back to the public key so emails keep working,
    // and say so in the log so it is not silent.
    let why = "";
    try { why = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
    // Safe to log: only the start and length of the key, never the key itself.
    console.log("database: service key refused (" + res.status + "), using the public key instead. Check SUPABASE_SERVICE_KEY in Netlify."
      + " | key starts '" + sk.slice(0, 8) + "', length " + sk.length + " | Supabase said: " + why);
    res = await attempt(SUPABASE_KEY);
  }
  if (!res.ok) throw new Error("Database " + (method || "GET") + " failed (" + res.status + ") " + path.split("?")[0]);
  if (method === "PATCH" || method === "POST") return null;
  return res.json();
}
async function sendMail(mail) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set in Netlify");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(mail)
  });
  const out = await res.json().catch(function () { return {}; });
  // one plain log line for every email, so Netlify's function log shows who it went to and what happened
  const line = "email | to: " + [].concat(mail.to).join(",") + " | bcc: " + ([].concat(mail.bcc || []).join(",") || "-")
    + " | subject: " + mail.subject;
  if (!res.ok) { console.log(line + " | FAILED: " + JSON.stringify(out)); throw new Error("Resend refused it: " + JSON.stringify(out)); }
  console.log(line + " | sent");
  return out;
}
// Assessor emails go to the assessor; Keir gets a hidden copy, and replies come to Keir, not the client.
const COPY_TO = "keir@dyslexiauk.co.uk";
function withCopy(mail) {
  if (String(mail.to).toLowerCase() === COPY_TO) return Object.assign({}, mail, { reply_to: COPY_TO });
  return Object.assign({}, mail, { bcc: [COPY_TO], reply_to: COPY_TO });
}
function reply(code, obj) { return { statusCode: code, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) }; }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* ---------------- what is this booking? ---------------- */
function describe(b, slot, assessor) {
  const details = b.combined_details || "";
  const type = b.assessment_type || "";
  const assessorName = (assessor && assessor.first_name) || "";
  const isKeir = assessorName === "Keir";
  const subs = pick(details, /Assessment\(s\): ([^|]+)/);
  const needs = pick(details, /Needs: ([^|]+)/);
  const delivery = pick(details, /Delivery: ([^|]+)/);

  let name = type;
  if (subs) {
    name = subs + " Assessment" + (delivery ? (/canterbury/i.test(delivery) ? " (face to face in Canterbury)" : " (remote)") : "");
  } else if (needs) {
    if (type === HOME) name = "Home based Assessment \u2013 " + needs;
    else name = needs + (delivery ? (/lyminge/i.test(delivery) ? " (face to face in Lyminge)" : " (remote)") : "");
  }

  const age = details.split(" | ")[0] || "";
  const isChild = /^(Primary|Secondary)/i.test(age);
  const keirQuestionnaires = isKeir && KEIR_QUESTIONNAIRE_TYPES.indexOf(type) !== -1;
  const remote = isKeir && (type === EXPRESS || type === REMOTE_DYSLEXIA || /^remote/i.test(delivery));
  const kentBrand = isKeir && type !== EXPRESS;
  const brand = kentBrand ? "Kent Dyslexia" : "Dyslexia UK";

  return {
    details: details, type: type, assessorName: assessorName, isKeir: isKeir, subs: subs, delivery: delivery,
    assessmentName: name, age: age, isChild: isChild, keirQuestionnaires: keirQuestionnaires,
    meet: remote, kentBrand: kentBrand, brand: brand,
    firstName: String(b.client_name || "").trim().split(/\s+/)[0] || "",
    when: longDate(slot.date) + " at " + clock(slot.start_time),
    from: "Keir, " + brand + " <" + FROM_ADDRESS + ">",
    replyTo: kentBrand ? "kentdyslexia@assessmentbooking.co.uk" : "dyslexiauk@assessmentbooking.co.uk",
    signoff: ["Kind regards,", "Keir", brand]
  };
}

/* ---------------- rendering ---------------- */
// parts: {t} paragraph, {b} bold paragraph, {link:[label,url]}, {list:[[label,url,note]]}, {kv:[[label,value]]}
function render(d, greeting, parts, signoff) {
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
    } else if (p.kv) {
      html += "<p>";
      p.kv.forEach(function (kv, i) {
        html += (i ? "<br>" : "") + "<strong>" + esc(kv[0]) + ":</strong> " + esc(kv[1]);
        text += kv[0] + ": " + kv[1] + "\n";
      });
      html += "</p>";
      text += "\n";
    }
  });
  const so = signoff || d.signoff;
  html += "<p>" + so.map(esc).join("<br>") + "</p></div>";
  text += so.join("\n") + "\n";
  return { html: html, text: text };
}
function mailFor(d, to, subject, greeting, parts, extra) {
  const r = render(d, greeting, parts);
  return Object.assign({ from: d.from, reply_to: d.replyTo, to: to, subject: subject, html: r.html, text: r.text }, extra || {});
}

function questionnaireParts(d) {
  const parts = [];
  parts.push({ t: "Please complete and return the background questionnaires and complete the payment." });
  if (d.isChild) {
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
  return parts;
}
// What the client is actually having, written the way a person would say it.
// "Dyslexia Assessment/Dyscalculia Screener" is two services in one, so it is handled on its own.
function servicePhrase(d) {
  const t = String(d.type || "");
  if (/dyscalculia/i.test(t) && /dyslexia/i.test(t)) return "dyslexia assessment or dyscalculia screener";
  if (/dyscalculia/i.test(t)) return "dyscalculia screener";
  if (/adhd|dcd/i.test(t)) return "ADHD/DCD assessment";
  if (/access arrangements/i.test(t)) return "access arrangements assessment";
  if (/adult/i.test(t)) return "dyslexia assessment";
  if (/home/i.test(t)) return "dyslexia assessment";
  if (/express|remote/i.test(t)) return "dyslexia assessment";
  if (/screener/i.test(t)) return "dyslexia screener";
  return d.assessmentName || "assessment";
}
function serviceCap(d) {
  const s = servicePhrase(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function meetParts(d) {
  if (!d.meet) return [];
  const svc = servicePhrase(d);
  return [
    { b: "We will use Google Meet for the " + svc + ". Your meeting link is:" },
    { link: [MEET_LINK, MEET_LINK] },
    { b: "Please be aware that a laptop or large tablet will be required for the "
        + svc + " (a phone screen is too small). Please have a pen and lined paper to hand and if glasses / coloured overlays are used, also have these available." }
  ];
}

/* ---------------- the emails ---------------- */
// 1 and 3: sent to the client when they book
function composeClient(b, slot, assessor) {
  const d = describe(b, slot, assessor);
  const parts = [];
  let subject;
  if (!d.keirQuestionnaires) {
    subject = "Your assessment is booked \u2013 " + shortDate(slot.date);
    parts.push({ t: "Thank you for your booking." });
    if (d.isKeir) {
      parts.push({ t: "Your " + d.assessmentName + (d.type === "Access Arrangements" ? " appointment" : "") + " is booked for " + d.when + "." });
    } else {
      parts.push({ t: "Your " + d.assessmentName + " is booked for " + d.when + " with " + d.assessorName
        + ", who will be in touch over the next two days with further information." });
    }
    parts.push({ t: "If you have any questions in the meantime, please just reply to this email." });
  } else {
    subject = "Your booking and pre-assessment questionnaires";
    parts.push({ t: "Thank you for your booking for " + d.assessmentName + " on " + d.when + "." });
    questionnaireParts(d).forEach(function (p) { parts.push(p); });
    meetParts(d).forEach(function (p) { parts.push(p); });
    parts.push({ t: "Please do not hesitate to contact me if you have any queries prior to the "
      + serviceCap(d) + " and I look forward to seeing you soon." });
  }
  return mailFor(d, b.client_email, subject, "Dear " + (d.firstName || "client") + ",", parts);
}

// 4: five days before, Keir's clients
function composeReminder(b, slot, assessor) {
  const d = describe(b, slot, assessor);
  const parts = [];
  parts.push({ t: "Your " + d.assessmentName + " is in five days: " + d.when + "." });
  parts.push({ t: "If you have not yet completed the background questionnaires and payment, please do so before then \u2013 the links are below. If you have already sent them, please ignore this reminder." });
  questionnaireParts(d).slice(1).forEach(function (p) { parts.push(p); });
  meetParts(d).forEach(function (p) { parts.push(p); });
  parts.push({ t: "Please do not hesitate to contact me if you have any queries prior to the "
    + serviceCap(d) + " and I look forward to seeing you soon." });
  return mailFor(d, b.client_email, "Reminder: your assessment is on " + shortDate(slot.date), "Dear " + (d.firstName || "client") + ",", parts);
}

// 5: to the assessor when a booking is approved
function composeAssessor(b, slot, assessor, reassigned) {
  const d = describe(b, slot, assessor);
  const kv = [
    ["Client", b.client_name || ""],
    ["Assessment", d.assessmentName],
    ["Date and time", d.when],
    ["Age category", d.age],
    ["Person being assessed", b.dob || ""],
    ["Contact", [b.client_email, b.client_phone].filter(Boolean).join(" \u00b7 ")]
  ];
  if (b.client_address) kv.push(["Address", b.client_address]);
  if (d.delivery) kv.push(["Delivery", d.delivery]);
  if (d.meet) kv.push(["Google Meet", MEET_LINK]);
  const parts = [{ t: reassigned ? "An assessment has been allocated to you by Keir." : "A new assessment has been booked with you." }, { kv: kv.filter(function (x) { return x[1]; }) }];
  if (d.isKeir) {
    parts.push({ t: "The client has been sent the questionnaires and payment links automatically, so there is nothing to send." });
  } else {
    parts.push({ t: "Please send the client the background questionnaires and the payment information." });
  }
  parts.push({ t: "You can also see this booking on your own page and tick each step as you go. A calendar file is attached \u2013 open it to add the appointment to Outlook, Google Calendar, Apple Calendar or any other calendar." });
  return mailFor(d, assessor.email, (reassigned ? "Allocated to you \u2013 " : "New booking \u2013 ") + (b.client_name || "client") + ", " + shortDate(slot.date),
    "Hello " + d.assessorName + ",", parts, { attachments: icsAttachment(d, b, slot) });
}

// 7: to Keir the moment any booking is made, with a link straight into Phase 3.
// The link carries Keir's own key, so the email is as sensitive as the admin page itself.
function composeKeirAlert(b, slot, assessor, keirToken) {
  const d = describe(b, slot, assessor);
  const pending = b.status === "pending_approval";
  const url = "https://www.assessmentbooking.co.uk/Phase3-Admin?token=" + encodeURIComponent(keirToken || "")
    + "&view=" + (pending ? "pending" : "bookings");
  const parts = [
    { t: pending
      ? "A booking has been made with " + d.assessorName + " and is waiting for your approval."
      : "A booking has been made with " + d.assessorName + ". It was approved automatically, so nothing is needed from you." },
    { kv: [
      ["Client", b.client_name || ""],
      ["Assessment", d.assessmentName],
      ["Date and time", d.when],
      ["Assessor", d.assessorName]
    ].filter(function (x) { return x[1]; }) },
    { link: [pending ? "Open Pending approval" : "Open all bookings", url] }
  ];
  if (pending) parts.push({ t: "If you do nothing, it counts as approved after 24 hours." });
  parts.push({ t: "This link contains your admin key, so please do not forward this email." });
  // The invite is for Keir's own diary, so it is built from the booking alone: client, date,
  // time, location and assessment type. His own copy only, sent as an invitation so Gmail
  // offers "Add to calendar" rather than a file to download.
  const alertD = Object.assign({}, d, { signoff: ["Kind regards,", "Assessment Booking"] });
  return mailFor(alertD, COPY_TO, (pending ? "Needs approval \u2013 " : "New booking \u2013 ") + (b.client_name || "client") + " with " + d.assessorName + ", " + shortDate(slot.date),
    "Hello Keir,", parts,
    { from: "Booking alerts <" + FROM_ADDRESS + ">", reply_to: undefined, attachments: icsAttachment(alertD, b, slot, "REQUEST") });
}

// 8: cancellation. Returns { client, keir, assessor } (any may be null).
// Keir's and the assessor's copies carry a cancellation calendar file (same booking id, so it removes the entry).
function composeCancellation(b, slot, assessor, released) {
  const d = describe(b, slot, assessor);
  const client = b.client_email ? mailFor(d, b.client_email, "Your assessment has been cancelled \u2013 " + shortDate(slot.date),
    "Dear " + (d.firstName || "client") + ",",
    [{ t: "Your " + d.assessmentName + " on " + d.when + " has been cancelled, as agreed." },
     { t: "If you would like to book again in future, you are very welcome to do so. If you did not ask for this to be cancelled, please reply to this email." }]) : null;
  const cb = Object.assign({}, b, { reschedule_count: (Number(b.reschedule_count) || 0) + 1 });
  const kv = [["Client", b.client_name || ""], ["Assessment", d.assessmentName], ["Was", d.when],
    ["Assessor", d.assessorName],
    ["Time released", released ? "Yes, it is back on the booking calendar" : "No, it was less than 48 hours away"]];
  const keir = mailFor(d, COPY_TO, "Cancelled \u2013 " + (b.client_name || "client") + ", " + shortDate(slot.date), "Hello Keir,",
    [{ t: "This assessment has been cancelled." }, { kv: kv.filter(function (x) { return x[1]; }) },
     { t: "A cancellation calendar file is attached; opening it removes the appointment from your calendar." }],
    { from: "Booking alerts <" + FROM_ADDRESS + ">", reply_to: undefined, attachments: icsAttachment(d, cb, slot, "CANCEL") });
  const ass = (assessor && assessor.email && assessor.first_name !== "Keir")
    ? mailFor(d, assessor.email, "Cancelled \u2013 " + (b.client_name || "client") + ", " + shortDate(slot.date), "Hello " + assessor.first_name + ",",
      [{ t: (b.client_name || "The client") + "\u2019s assessment on " + d.when + " has been cancelled. Please remove it from your diary." },
       { t: "A cancellation calendar file is attached; opening it removes the appointment from most calendars." }],
      { attachments: icsAttachment(d, cb, slot, "CANCEL") })
    : null;
  return { client: client, keir: keir, assessor: ass };
}

// 6: reschedule. Returns { client, assessors:[mail...] }
function composeReschedule(b, slot, newAssessor, rec, oldAssessor) {
  const d = describe(b, slot, newAssessor);
  const oldWhen = longDate(rec.old_date) + " at " + clock(rec.old_start_time);
  const newWhen = d.when;

  const cparts = [
    { t: "Your " + d.assessmentName + " has been moved." },
    { kv: [["From", oldWhen], ["To", newWhen]] },
    { t: "Everything else is unchanged. If this new time does not suit you, please reply to this email." }
  ];
  if (d.meet) {
    cparts.push({ t: "Your Google Meet link is unchanged:" });
    cparts.push({ link: [MEET_LINK, MEET_LINK] });
  }
  const client = b.client_email
    ? mailFor(d, b.client_email, "Your assessment has moved to " + shortDate(slot.date), "Dear " + (d.firstName || "client") + ",", cparts)
    : null;

  const assessors = [];
  const reassigned = oldAssessor && newAssessor && oldAssessor.id !== newAssessor.id;
  if (newAssessor && newAssessor.email) {
    const ap = reassigned
      ? [{ t: (b.client_name || "A client") + "\u2019s assessment has been moved to you." }, { kv: [["Now", newWhen], ["Was", oldWhen + " with " + oldAssessor.first_name]] }]
      : [{ t: (b.client_name || "The client") + "\u2019s assessment has moved." }, { kv: [["From", oldWhen], ["To", newWhen]] }, { t: "The old time is back on your calendar." }];
    ap.push({ t: "An updated calendar file is attached. Opening it will update the appointment in most calendars." });
    assessors.push(mailFor(d, newAssessor.email, (reassigned ? "Booking moved to you \u2013 " : "Rescheduled \u2013 ") + (b.client_name || "client") + ", now " + shortDate(slot.date),
      "Hello " + newAssessor.first_name + ",", ap, { attachments: icsAttachment(d, b, slot) }));
  }
  if (reassigned && oldAssessor.email) {
    assessors.push(mailFor(d, oldAssessor.email, "Booking moved \u2013 " + (b.client_name || "client"),
      "Hello " + oldAssessor.first_name + ",",
      [{ t: (b.client_name || "A client") + "\u2019s assessment on " + oldWhen + " has been moved to " + newAssessor.first_name + " on " + newWhen + "." },
       { t: "Please remove it from your diary. The old time is back on your calendar." }]));
  }
  return { client: client, assessors: assessors, assessorRecipients: [newAssessor].concat(reassigned ? [oldAssessor] : []) };
}

/* ---------------- who may be emailed ---------------- */
// Assessor emails stay off until ASSESSOR_EMAILS is set to "on" in Netlify.
// Keir's own copy always works, because it only goes to him.
function assessorAllowed(a) {
  return !!a && (a.first_name === "Keir" || process.env.ASSESSOR_EMAILS === "on");
}
function effectiveAssessor(b, slot, assessors) {
  if (b.status === "taken_over" && b.taken_over_by) {
    const t = assessors.find(function (a) { return a.first_name === b.taken_over_by; });
    if (t) return t;
  }
  return assessors.find(function (a) { return String(a.id) === String(slot.assessor_id); }) || null;
}

/* ---------------- assessor notification for one booking ---------------- */
async function notifyAssessor(b, assessors, dry, reassigned) {
  const slots = await sb("slots?id=eq." + encodeURIComponent(b.slot_id) + "&select=*");
  const slot = slots[0];
  if (!slot) return { status: "skipped", reason: "slot not found" };
  const a = effectiveAssessor(b, slot, assessors);
  if (!a) return { status: "skipped", reason: "assessor not found" };
  if (!a.email) return { status: "skipped", reason: "no email address saved for " + a.first_name + " (add it in Manage assessors)" };
  const mail = withCopy(composeAssessor(b, slot, a, reassigned));
  if (dry) return { status: "would-send", to: a.first_name, subject: mail.subject };
  await sendMail(mail);
  await sb("bookings?id=eq." + encodeURIComponent(b.id), "PATCH", { assessor_notified_at: new Date().toISOString() });
  return { status: "sent", to: a.email };
}

/* ---------------- the timed sweep: runs every 15 minutes ---------------- */
async function sweep(dry) {
  const out = { assessorNotices: [], reminders: [], note: dry ? "dry run - nothing was sent" : "" };
  const assessors = await sb("assessors?select=*");

  // (a) assessor notices for bookings that are now approved (by Keir, or by the 24 hour rule)
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const due = await sb("bookings?assessor_notified_at=is.null&status=in.(approved,taken_over)&created_at=gte."
    + encodeURIComponent(since) + "&select=*");
  for (const b of due) {
    try {
      const r = await notifyAssessor(b, assessors, dry);
      out.assessorNotices.push(Object.assign({ client: b.client_name }, r));
      if (r.status === "sent") await sleep(600);
    } catch (e) { out.assessorNotices.push({ client: b.client_name, status: "error", reason: String(e.message || e) }); }
  }

  // (b) five day reminders for Keir's clients, sent between 8am and 8pm UK time
  const now = londonNow();
  if (now.hour >= 8 && now.hour < 20) {
    const from = addDaysYmd(now.ymd, 1);
    const to = addDaysYmd(now.ymd, 5);
    const slots = await sb("slots?date=gte." + from + "&date=lte." + to + "&select=*");
    if (slots.length) {
      const ids = slots.map(function (s) { return s.id; }).join(",");
      const cand = await sb("bookings?reminder_sent_at=is.null&status=eq.approved&slot_id=in.(" + ids + ")&select=*");
      for (const b of cand) {
        try {
          const slot = slots.find(function (s) { return String(s.id) === String(b.slot_id); });
          const a = slot && assessors.find(function (x) { return String(x.id) === String(slot.assessor_id); });
          if (!slot || !a || a.first_name !== "Keir") continue;
          if (KEIR_QUESTIONNAIRE_TYPES.indexOf(b.assessment_type) === -1) continue;
          if (b.assessment_conducted || !b.client_email) continue;
          // booked within five days of the assessment: they have only just had the full email, so no reminder
          const createdDay = londonNow(new Date(b.created_at).getTime()).ymd;
          if (createdDay > addDaysYmd(slot.date, -5)) continue;
          const mail = composeReminder(b, slot, a);
          if (dry) { out.reminders.push({ client: b.client_name, status: "would-send", subject: mail.subject }); continue; }
          await sendMail(mail);
          await sb("bookings?id=eq." + encodeURIComponent(b.id), "PATCH", { reminder_sent_at: new Date().toISOString() });
          out.reminders.push({ client: b.client_name, status: "sent" });
          await sleep(600);
        } catch (e) { out.reminders.push({ client: b.client_name, status: "error", reason: String(e.message || e) }); }
      }
    }
  } else {
    out.reminders.push({ status: "skipped", reason: "outside 8am-8pm UK time" });
  }
  return out;
}

module.exports = {
  MEET_LINK, FROM_ADDRESS, LINKS, KEIR_QUESTIONNAIRE_TYPES, NAOMI_TYPES,
  longDate, shortDate, clock, addDaysYmd, londonNow, londonToUtcMs, buildIcs,
  sb, sendMail, withCopy, reply, describe,
  composeClient, composeReminder, composeAssessor, composeReschedule, composeKeirAlert, composeCancellation,
  assessorAllowed, effectiveAssessor, notifyAssessor, sweep
};
