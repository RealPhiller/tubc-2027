import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, onSnapshot, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const firebaseConfig = {
  apiKey: "AIzaSyDfklg5XhpY2OAR34xLb5bHwJc5JzcVv5g",
  authDomain: "tubcinternal.page",
  projectId: "tubc-2027",
  storageBucket: "tubc-2027.firebasestorage.app",
  messagingSenderId: "1027304393926",
  appId: "1:1027304393926:web:32e8227211d680e130dbc7"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const applications = collection(db, "headApplications");

// These must match firestore.rules: the domain, the departments, the text limits and the closing time.
const DOMAIN = "tbs.tu.ac.th";
const BOOT_ADMIN = "puripat_rob67@tbs.tu.ac.th";
const CLOSES = Date.parse("2027-01-03T00:00:00+07:00");
const DEPARTMENTS = { ER: 2, Inventory: 1, PR: 1, Venue: 1, Creative: 2, Excursion: 1, Photographer: 1, IT: 2, Document: 1, Buddy: 1 };
const RANKS = ["rank1", "rank2", "rank3"];
const QUESTIONS = [
  { id: "fullName", label: "Full name", hint: "First name and last name", required: true, max: 100, autocomplete: "name" },
  { id: "nickname", label: "Nickname", required: true, max: 50 },
  { id: "phone", label: "Phone number", required: true, max: 20, type: "tel", autocomplete: "tel" },
  { id: "lineId", label: "LINE ID", required: true, max: 50 },
  { id: "rank1", label: "Department Rank 1", hint: "Your first choice", required: true, choice: true },
  { id: "rank2", label: "Department Rank 2", hint: "Your second choice", required: true, choice: true },
  { id: "rank3", label: "Department Rank 3", hint: "Your third choice", required: true, choice: true },
  { id: "reason", label: "Why do you want to be head of your desired department of TUBC 2027?", hint: "Optional", max: 2000, long: true },
  { id: "portfolio", label: "Portfolio", hint: "Optional, for Creative applicants only. Paste a link (Google Drive, Canva, Behance…) and make sure anyone with the link can view it.", max: 500, type: "url" }
];

const byId = id => document.getElementById(id);
const form = byId("form");
const closed = () => Date.now() >= CLOSES;
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
let me = null;      // signed-in person: { email, admin, tbs }
let mine = null;    // their saved application
let people = [];    // admin only
let filter = "";
let sending = false;
let stopList;
let visit = 0;

// Builds an element. Text is always set as text, never as HTML, because applicants type it.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on") || key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
}

/* ---------- Form ---------- */
function field(id) { return form.elements[id]; }

function buildForm() {
  const cards = QUESTIONS.map(q => {
    const about = [q.hint && q.id + "-hint", q.id + "-error"].filter(Boolean).join(" ");
    const shared = { id: q.id, name: q.id, "aria-describedby": about, "aria-required": String(!!q.required) };
    let input;
    if (q.choice) {
      input = el("select", shared, el("option", { value: "" }, "Choose"),
        ...Object.entries(DEPARTMENTS).map(([name, count]) => el("option", { value: name }, name + " (" + count + (count > 1 ? " positions)" : " position)"))));
    } else if (q.long) input = el("textarea", { ...shared, maxLength: q.max, rows: 5 });
    else input = el("input", { ...shared, type: q.type || "text", maxLength: q.max, autocomplete: q.autocomplete || "off", placeholder: q.type === "url" ? "https://" : "" });
    return el("div", { className: "card question", id: q.id + "-card" },
      el("label", { htmlFor: q.id }, q.label, q.required ? el("span", { className: "star", ariaHidden: "true" }, " *") : null),
      q.hint ? el("p", { className: "hint", id: q.id + "-hint" }, q.hint) : null,
      input,
      q.long ? el("p", { className: "count", id: q.id + "-count" }) : null,
      el("p", { className: "error", id: q.id + "-error" }));
  });
  form.append(
    el("div", { className: "card question" }, el("span", { className: "label" }, "Email"), el("p", { className: "fixed", id: "email" })),
    ...cards,
    el("div", { className: "send" },
      el("p", { className: "error send-error", id: "send-error", role: "alert" }),
      el("button", { className: "primary", id: "send" }, "Submit"),
      el("button", { type: "button", className: "link", id: "back", onclick: () => { clearDraft(); showDone(); } }, "Back without changing")),
    el("p", { className: "privacy" }, "Only TUBC 2027 admins can see your answers. We use them only to choose Heads of Department."));
}

function refreshForm() {
  const chosen = RANKS.map(id => field(id).value);
  RANKS.forEach((id, i) => {
    for (const option of field(id).options) option.disabled = !!option.value && chosen.some((value, j) => j !== i && value === option.value);
  });
  byId("portfolio-card").hidden = !chosen.includes("Creative");
  byId("reason-count").textContent = field("reason").value.length + " / 2000";
}

// "+66 81 234 5678" and "081-234-5678" are both saved as 0812345678.
function cleanPhone(value) {
  const digits = value.replace(/[\s().-]/g, "");
  const thai = digits.match(/^(?:\+66|66)0?(\d{8,9})$/);
  return thai ? "0" + thai[1] : digits;
}
function cleanLink(value) {
  if (!value) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value.replace(/^http:/i, "https:") : "https://" + value;
}
function answers() {
  const out = {};
  for (const q of QUESTIONS) out[q.id] = field(q.id).value.trim();
  out.fullName = out.fullName.replace(/\s+/g, " ");
  out.phone = cleanPhone(out.phone);
  out.portfolio = RANKS.some(id => out[id] === "Creative") ? cleanLink(out.portfolio) : "";
  return out;
}
function problem(id, data) {
  const q = QUESTIONS.find(item => item.id === id);
  if (q.required && !data[id]) return q.choice ? "Choose a department." : "This is a required question.";
  if (id === "fullName" && !data[id].includes(" ")) return "Enter your first name and last name.";
  if (id === "phone" && !/^(0\d{8,9}|\+\d{8,15})$/.test(data[id])) return "Enter a phone number like 081 234 5678.";
  if (q.choice && RANKS.some(other => other !== id && data[other] === data[id])) return "Choose a different department for each rank.";
  if (id === "portfolio" && data[id]) {
    let host = "";
    try { const url = new URL(data[id]); if (url.protocol === "https:") host = url.hostname; } catch { /* shown below */ }
    if (!host.includes(".") || /\s/.test(data[id]) || data[id].length > 500) return "Paste a full link, like https://drive.google.com/…";
  }
  return "";
}
function showProblem(id, message) {
  byId(id + "-error").textContent = message;
  byId(id + "-card").classList.toggle("bad", !!message);
  field(id).setAttribute("aria-invalid", String(!!message));
}

// Unsent answers stay in this browser tab only, in case the phone reloads the page.
const draftKey = () => "tubc-head-application:" + me?.email;
function saveDraft() {
  try { sessionStorage.setItem(draftKey(), JSON.stringify(Object.fromEntries(QUESTIONS.map(q => [q.id, field(q.id).value])))); } catch { /* private mode */ }
}
function readDraft() { try { return JSON.parse(sessionStorage.getItem(draftKey())); } catch { return null; } }
function clearDraft() { try { sessionStorage.removeItem(draftKey()); } catch { /* private mode */ } }

function fillForm() {
  const from = readDraft() || mine || {};
  for (const q of QUESTIONS) { field(q.id).value = from[q.id] || ""; showProblem(q.id, ""); }
  byId("send-error").textContent = "";
  byId("email").textContent = me.email;
  byId("send").textContent = mine ? "Save changes" : "Submit";
  byId("back").hidden = !mine;
  refreshForm();
}

form.addEventListener("input", event => {
  refreshForm();
  saveDraft();
  // Once a card shows an error, it clears as soon as the answer is right.
  const data = answers();
  const check = RANKS.includes(event.target.name) ? RANKS : [event.target.name];
  for (const id of check) if (byId(id + "-error").textContent) showProblem(id, problem(id, data));
  if (byId("portfolio-card").hidden) showProblem("portfolio", "");
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (sending || !me?.tbs) return;
  if (closed()) return showClosed();
  const data = answers();
  let first = "";
  for (const q of QUESTIONS) {
    const message = problem(q.id, data);
    showProblem(q.id, message);
    if (message && !first) first = q.id;
  }
  byId("send-error").textContent = first ? "Please check the questions marked in red." : "";
  if (first) {
    field(first).focus({ preventScroll: true });
    byId(first + "-card").scrollIntoView({ block: "center" });
    return;
  }
  const button = byId("send");
  const label = button.textContent;
  const email = me.email;
  sending = true;
  button.disabled = true;
  button.textContent = "Sending…";
  try {
    const ref = doc(applications, email);
    await runTransaction(db, async transaction => {
      const saved = await transaction.get(ref);
      transaction.set(ref, { ...data, email, createdAt: saved.exists() ? saved.data().createdAt : serverTimestamp(), updatedAt: serverTimestamp() });
    });
    if (me?.email !== email) return;
    mine = { ...data, email };
    clearDraft();
    showDone();
  } catch (error) {
    if (closed()) return showClosed();
    byId("send-error").textContent = error.code === "permission-denied"
      ? "Your application was not sent. Reload the page and try again. Your answers are still here."
      : "Your application was not sent. Check your internet connection and try again. Your answers are still here.";
  } finally {
    sending = false;
    button.disabled = false;
    button.textContent = label;
  }
});

/* ---------- Which page to show ---------- */
function show(id) {
  for (const name of ["loading", "gate", "closed", "form", "done"]) byId(name).hidden = name !== id;
  byId("intro").hidden = id === "done" || id === "closed";
  byId("required-note").hidden = id !== "form";
}
function top(id) {
  byId(id).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function showForm() { fillForm(); show("form"); }
function showClosed() { show("closed"); window.scrollTo(0, 0); }
function showDone() {
  show("done");
  byId("edit").hidden = byId("edit-hint").hidden = closed();
  byId("answers").open = false;
  byId("answers").querySelector("dl").replaceChildren(...details(mine));
  top("done-title");
}
function details(data) {
  const rows = [["Email", data.email], ...QUESTIONS.map(q => [q.label, q.id === "phone" ? showPhone(data.phone) : data[q.id]])];
  return rows.filter(row => row[1]).flatMap(([label, value]) => [el("dt", {}, label), el("dd", {}, value)]);
}
const showPhone = phone => /^0\d{9}$/.test(phone) ? phone.slice(0, 3) + "-" + phone.slice(3, 6) + "-" + phone.slice(6) : phone;
byId("edit").onclick = () => { if (closed()) return showClosed(); showForm(); top("title"); };

/* ---------- Sign-in ---------- */
const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|TikTok|musical_ly|Twitter|Snapchat|LinkedInApp|GSA\/|; ?wv\)/i.test(navigator.userAgent);
byId("inapp").hidden = !inApp;
byId("copy").onclick = async () => {
  const url = location.origin + location.pathname;
  try { await navigator.clipboard.writeText(url); byId("copy").textContent = "Copied. Paste it into Safari or Chrome."; }
  catch { prompt("Copy this link:", url); }
};
async function signIn() {
  byId("login-error").textContent = "";
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account", hd: DOMAIN });
  try { await signInWithPopup(auth, provider); }
  catch (error) {
    if (error.code === "auth/popup-closed-by-user" || error.code === "auth/cancelled-popup-request") return;
    byId("login-error").textContent = error.code === "auth/popup-blocked"
      ? "Allow pop-ups for this site, then try again."
      : "Sign-in didn't finish. Try again, or open this page in Safari or Chrome.";
    byId("inapp").hidden = false;
  }
}
byId("login").onclick = byId("switch").onclick = signIn;

onAuthStateChanged(auth, async user => {
  const now = ++visit;
  stopList?.();
  stopList = undefined;
  me = mine = null;
  people = [];
  filter = "";
  for (const id of ["people", "departments"]) byId(id).replaceChildren();
  byId("answers").querySelector("dl").replaceChildren();
  byId("tabs").hidden = byId("admin").hidden = true;
  byId("public").hidden = false;
  byId("account").hidden = !user;
  byId("account-email").textContent = user?.email || "";
  const gateText = byId("gate-text");
  byId("gate-title").textContent = "Sign in to start";
  gateText.replaceChildren("Use your TBS Google account, the one ending in ", el("b", {}, "@" + DOMAIN), ".");
  if (!user) return closed() ? showClosedGate() : show("gate");

  show("loading");
  byId("loading").textContent = "Loading…";
  const email = (user.email || "").toLowerCase();
  const tbs = user.emailVerified && email.endsWith("@" + DOMAIN);
  let admin = email === BOOT_ADMIN && user.emailVerified;
  let saved = null;
  try {
    const [member, application] = await Promise.all([
      admin ? null : getDoc(doc(db, "members", email)),
      tbs ? getDoc(doc(applications, email)) : null
    ]);
    if (member?.exists() && member.data().role === "admin") admin = true;
    if (application?.exists()) saved = application.data();
  } catch {
    if (now === visit) byId("loading").textContent = "This page couldn't load. Check your internet connection, then reload.";
    return;
  }
  if (now !== visit) return;
  me = { email, admin, tbs };
  mine = saved;
  if (!tbs) {
    gateText.replaceChildren("You're signed in as ", el("b", {}, email), ". Only TBS accounts ending in ", el("b", {}, "@" + DOMAIN), " can apply.");
    show("gate");
  } else if (mine && !(readDraft() && !closed())) showDone();
  else if (closed()) showClosed();
  else showForm();
  if (admin) {
    byId("tabs").hidden = false;
    startList();
    openTab("list");
  }
});
// After the deadline, signing in still lets applicants see their answers.
function showClosedGate() {
  show("gate");
  byId("closed").hidden = false;
  byId("intro").hidden = true;
  byId("gate-title").textContent = "Already applied?";
  byId("gate-text").textContent = "Sign in with your TBS account to see your answers.";
}

/* ---------- Admin ---------- */
function openTab(name) {
  byId("admin").hidden = name !== "list";
  byId("public").hidden = name === "list";
  for (const button of document.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", String(button.dataset.tab === name));
}
for (const button of document.querySelectorAll("[data-tab]")) button.onclick = () => openTab(button.dataset.tab);

function startList() {
  byId("total").textContent = "Loading…";
  byId("download").disabled = true;
  stopList = onSnapshot(applications, snapshot => {
    people = snapshot.docs.map(item => item.data({ serverTimestamps: "estimate" }));
    people.sort((a, b) => sent(b) - sent(a));
    renderList();
  }, () => { byId("total").textContent = "Applications couldn't load. Reload the page to try again."; });
}
const sent = person => person.createdAt?.toMillis?.() || 0;
const ranks = person => RANKS.map(id => person[id]);

function renderList() {
  byId("total").textContent = people.length === 1 ? "1 application" : people.length + " applications";
  byId("download").disabled = !people.length;
  const choose = name => () => { filter = name; renderList(); };
  byId("departments").replaceChildren(
    el("button", { type: "button", "aria-pressed": String(!filter), onclick: choose("") }, "All", el("small", {}, people.length + " total")),
    ...Object.keys(DEPARTMENTS).map(name => el("button", { type: "button", "aria-pressed": String(filter === name), onclick: choose(name) }, name,
      el("small", {}, people.filter(p => p.rank1 === name).length + " first · " + people.filter(p => ranks(p).includes(name)).length + " total"))));
  const open = new Set([...byId("people").querySelectorAll("details[open]")].map(node => node.dataset.email));
  const list = filter ? people.filter(p => ranks(p).includes(filter)).sort((a, b) => ranks(a).indexOf(filter) - ranks(b).indexOf(filter)) : people;
  byId("people").replaceChildren(...list.map(person => {
    const card = el("details", { className: "card person", open: open.has(person.email) },
      el("summary", {}, el("strong", {}, person.fullName + " (" + person.nickname + ")"),
        el("span", {}, ranks(person).map((name, i) => (i + 1) + ". " + name).join("  "))),
      el("dl", {}, ...details(person), el("dt", {}, "Sent"), el("dd", {}, time.format(sent(person)))));
    card.dataset.email = person.email;
    // Only https links become clickable.
    if (/^https:\/\//.test(person.portfolio || "")) [...card.querySelectorAll("dd")].find(dd => dd.textContent === person.portfolio)
      ?.replaceChildren(el("a", { href: person.portfolio, target: "_blank", rel: "noopener noreferrer" }, person.portfolio));
    return card;
  }));
  if (!list.length) byId("people").append(el("p", { className: "card" }, people.length ? "Nobody has chosen " + filter + " yet." : "No applications yet."));
}

// A cell that starts with = + - @ would run as a formula in a spreadsheet, so it gets a leading apostrophe.
const cell = value => { const text = String(value ?? ""); return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"'; };
function csv() {
  const head = ["Sent", "Email", ...QUESTIONS.map(q => q.label)];
  const rows = people.map(p => [time.format(sent(p)), p.email, ...QUESTIONS.map(q => q.id === "phone" ? showPhone(p.phone) : p[q.id])]);
  return "\ufeff" + [head, ...rows].map(row => row.map(cell).join(",")).join("\r\n");
}
byId("download").onclick = () => {
  const url = URL.createObjectURL(new Blob([csv()], { type: "text/csv;charset=utf-8" }));
  el("a", { href: url, download: "tubc-2027-head-applications.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

buildForm();
