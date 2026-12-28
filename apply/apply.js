import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, Bytes, collection, doc, getDoc, onSnapshot, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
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

// These must match firestore.rules: the domain, the departments, the text and CV limits, and the closing time.
const DOMAIN = "tbs.tu.ac.th";
const BOOT_ADMIN = "puripat_rob67@tbs.tu.ac.th";
const CLOSES = Date.parse("2027-01-03T00:00:00+07:00");
const DEPARTMENTS = { ER: 2, Inventory: 1, PR: 1, Venue: 1, Creative: 2, Excursion: 1, Photographer: 1, IT: 2, Document: 1, Buddy: 1, Competition: 0 }; // 0 = no number shown
const RANKS = ["rank1", "rank2", "rank3"];
const QUESTIONS = [
  { id: "fullName", label: "Full name", hint: "First name and last name", required: true, max: 100, autocomplete: "name" },
  { id: "nickname", label: "Nickname", required: true, max: 50 },
  { id: "phone", label: "Phone number", required: true, max: 20, type: "tel", autocomplete: "tel" },
  { id: "lineId", label: "LINE ID", required: true, max: 50 },
  { id: "rank1", label: "Department Rank 1", hint: "Your first choice", required: true, choice: true },
  { id: "rank2", label: "Department Rank 2", hint: "Optional. Your second choice", choice: true },
  { id: "rank3", label: "Department Rank 3", hint: "Optional. Your third choice", choice: true },
  { id: "reason", label: "Why do you want to be head of your desired department of TUBC 2027?", hint: "Optional", max: 2000, long: true },
  { id: "portfolio", label: "Portfolio", hint: "Optional, for Creative applicants only. Paste a link (Google Drive, Canva, Behance…) and make sure anyone with the link can view it.", max: 500, type: "url" }
];

// The CV is kept in the database in parts (headApplications/{email}/cv/0 to 4), because one document holds at most 1 MB.
const CV_MAX = 4 * 1024 * 1024;
const CV_PART = 900000;
const CV_PARTS = 5;

const byId = id => document.getElementById(id);
const form = byId("form");
const closed = () => Date.now() >= CLOSES;
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
let me = null;      // signed-in person: { email, admin, tbs }
let mine = null;    // their saved application
let people = [];    // admin only
let editing = null; // admin only: the other person's application that is open in the form
let filter = "";
let sending = false;
let base = "";      // the sent version that the answers in the form started from
let cv = null;        // a CV chosen but not sent yet: { name, bytes }
let cvRemoved = false; // the CV already sent should be taken off
let stopList;
let visit = 0;
// The application in the form: the one an admin is editing, or the signed-in person's own.
const formEmail = () => editing ? editing.email : me?.email;
const formSaved = () => editing || mine;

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
        ...Object.entries(DEPARTMENTS).map(([name, count]) => el("option", { value: name }, name + (count ? " (" + count + (count > 1 ? " positions)" : " position)") : ""))));
    } else if (q.long) input = el("textarea", { ...shared, maxLength: q.max, rows: 5 });
    else input = el("input", { ...shared, type: q.type || "text", maxLength: q.max, autocomplete: q.autocomplete || "off", placeholder: q.type === "url" ? "https://" : "" });
    return el("div", { className: "card question", id: q.id + "-card" },
      el("label", { htmlFor: q.id }, q.label, q.required ? el("span", { className: "star", ariaHidden: "true" }, " *") : null),
      q.hint ? el("p", { className: "hint", id: q.id + "-hint" }, q.hint) : null,
      input,
      q.long ? el("p", { className: "count", id: q.id + "-count" }) : null,
      el("p", { className: "error", id: q.id + "-error" }));
  });
  cards.splice(QUESTIONS.findIndex(q => q.id === "reason") + 1, 0, cvCard());
  form.append(
    el("div", { className: "card question" }, el("span", { className: "label" }, "Email"), el("p", { className: "fixed", id: "email" })),
    ...cards,
    el("div", { className: "send" },
      el("p", { className: "error send-error", id: "send-error", role: "alert" }),
      el("button", { className: "primary", id: "send" }, "Submit"),
      el("button", { type: "button", className: "link", id: "back", onclick: () => { if (sending) return; clearDraft(); if (editing) openTab("list"); else showDone(); } }, "Back without changing")),
    el("p", { className: "privacy" }, "Only TUBC 2027 admins can see your answers and CV. We use them only to choose Heads of Department."));
}

function refreshForm() {
  const chosen = RANKS.map(id => field(id).value);
  RANKS.forEach((id, i) => {
    for (const option of field(id).options) option.disabled = !!option.value && chosen.some((value, j) => j !== i && value === option.value);
  });
  byId("portfolio-card").hidden = !chosen.includes("Creative");
  byId("reason-count").textContent = field("reason").value.length + " / 2000";
}

/* ---------- CV (optional) ---------- */
function cvCard() {
  const picker = el("input", { type: "file", id: "cv-file", accept: "application/pdf,.pdf", hidden: true });
  picker.addEventListener("input", event => event.stopPropagation());
  picker.addEventListener("change", () => { const file = picker.files[0]; picker.value = ""; if (file) chooseCv(file); });
  return el("div", { className: "card question", id: "cv-card" },
    el("span", { className: "label", id: "cv-label" }, "CV"),
    el("p", { className: "hint", id: "cv-hint" }, "Optional. PDF only, up to 4 MB."),
    picker,
    el("p", { className: "file", id: "cv-name", role: "status" }),
    el("div", { className: "file-buttons" },
      el("button", { type: "button", id: "cv", "aria-describedby": "cv-label cv-hint cv-name cv-error", onclick: () => picker.click() }),
      el("button", { type: "button", id: "cv-remove", className: "link", onclick: removeCv })),
    el("p", { className: "error", id: "cv-error", role: "alert" }));
}
const megabytes = bytes => bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
const sentCv = () => cvRemoved ? "" : formSaved()?.cvName || "";
function refreshCv(message = "") {
  const name = cv ? cv.name + " (" + megabytes(cv.bytes.length) + ")" : sentCv();
  byId("cv-name").textContent = name;
  byId("cv-name").hidden = !name;
  byId("cv").textContent = name ? "Choose another PDF" : "Choose PDF";
  byId("cv-remove").textContent = message ? "Continue without this file" : "Remove";
  byId("cv-remove").hidden = !name && !message;
  byId("cv-error").textContent = message;
  byId("cv-card").classList.toggle("bad", !!message);
}
// Takes away the newest thing first: the message, then the file just chosen, then the CV already sent.
function removeCv() {
  if (!byId("cv-error").textContent) {
    if (cv) cv = null;
    else cvRemoved = true;
  }
  refreshCv();
  saveDraft();
  byId("cv").focus();
}
async function chooseCv(file) {
  const now = visit;
  const button = byId("send");
  let message = "";
  let bytes;
  if (!/\.pdf$/i.test(file.name)) message = "This isn't a PDF. Save your CV as a PDF, then choose it again.";
  else if (file.size > CV_MAX) message = "This file is too big. Choose a PDF up to 4 MB.";
  else {
    button.disabled = true;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { message = "This file couldn't be opened. Choose it again."; }
    button.disabled = sending;
    if (now !== visit) return;
    if (bytes && String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") message = "This file isn't a working PDF. Save your CV as a PDF, then choose it again.";
  }
  if (!message) cv = { name: file.name.slice(0, -4).slice(0, 100).trim() + ".pdf", bytes };
  refreshCv(message);
  saveDraft();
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
  if (id === "rank2" && !data.rank2 && data.rank3) return "Choose Rank 2 first, or clear Rank 3.";
  if (q.choice && data[id] && RANKS.some(other => other !== id && data[other] === data[id])) return "Choose a different department for each rank.";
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

// Two versions of an application are the same when every answer is the same.
const version = data => data ? JSON.stringify([...QUESTIONS.map(q => data[q.id] || ""), data.cvName || ""]) : "";

// Unsent answers stay in this browser tab only, in case the phone reloads the page. A chosen file can't be kept.
const draftKey = () => "tubc-head-application:" + formEmail();
function saveDraft() {
  try { sessionStorage.setItem(draftKey(), JSON.stringify({ base, cvRemoved, cvChosen: cv?.name || "", ...Object.fromEntries(QUESTIONS.map(q => [q.id, field(q.id).value])) })); } catch { /* private mode */ }
}
function readDraft() { try { return JSON.parse(sessionStorage.getItem(draftKey())); } catch { return null; } }
function clearDraft() { try { sessionStorage.removeItem(draftKey()); } catch { /* private mode */ } }

function fillForm() {
  const draft = readDraft();
  const saved = formSaved();
  const from = draft || saved || {};
  base = draft ? draft.base || "" : version(saved);
  for (const q of QUESTIONS) { field(q.id).value = from[q.id] || ""; showProblem(q.id, ""); }
  cv = null;
  cvRemoved = !!draft?.cvRemoved;
  refreshCv(draft?.cvChosen ? "The page reloaded, so please choose your CV again: " + draft.cvChosen : "");
  byId("send-error").textContent = "";
  byId("email").textContent = formEmail();
  byId("send").textContent = saved ? "Save changes" : "Submit";
  byId("back").hidden = !saved;
  if (saved && base !== version(saved)) warnNewer();
  refreshForm();
}
// The same person sent other answers from another tab or phone after starting these.
function warnNewer() {
  if (editing) {
    byId("send-error").textContent = "This application changed after you started editing. Saving will replace the newer answers. To keep them, choose \"Back without changing\".";
    byId("send").textContent = "Replace the newer answers";
    return;
  }
  byId("send-error").textContent = "You already sent an application with different answers. Sending this one will replace it. To keep the one you sent, choose \"Back without changing\".";
  byId("send").textContent = "Replace my application";
  byId("back").hidden = false;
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
  if (sending || !(me?.tbs || editing)) return;
  if (closed() && !editing) return showClosed();
  const data = answers();
  let first = "";
  for (const q of QUESTIONS) {
    const message = problem(q.id, data);
    showProblem(q.id, message);
    if (message && !first) first = q.id;
    if (q.id === "reason" && !first && byId("cv-error").textContent) first = "cv";
  }
  byId("send-error").textContent = first ? "Please check the questions marked in red." : "";
  if (first) {
    field(first).focus({ preventScroll: true });
    byId(first + "-card").scrollIntoView({ block: "center" });
    return;
  }
  const button = byId("send");
  let label = button.textContent;
  const who = me.email;
  const target = editing;
  const email = formEmail();
  const file = cv;
  const removed = cvRemoved;
  let next;
  sending = true;
  button.disabled = true;
  button.textContent = "Sending…";
  try {
    const ref = doc(applications, email);
    await runTransaction(db, async transaction => {
      const saved = await transaction.get(ref);
      const old = saved.exists() ? saved.data() : null;
      if (target && !old) throw Object.assign(new Error("deleted"), { deleted: true });
      const parts = file ? Math.ceil(file.bytes.length / CV_PART) : removed ? 0 : old?.cvParts || 0;
      next = { ...data, cvName: file ? file.name : parts ? old.cvName : "", cvParts: parts };
      const sentVersion = version(old);
      if (sentVersion && sentVersion !== version(formSaved()) && sentVersion !== version(next)) throw Object.assign(new Error("newer"), { newer: old });
      transaction.set(ref, { ...next, email, createdAt: old ? old.createdAt : serverTimestamp(), updatedAt: serverTimestamp() });
      if (!file && !removed) return;
      for (let i = 0; i < CV_PARTS; i++) {
        const part = doc(applications, email, "cv", String(i));
        if (i < parts) transaction.set(part, { data: Bytes.fromUint8Array(file.bytes.slice(i * CV_PART, (i + 1) * CV_PART)) });
        else transaction.delete(part);
      }
    });
    if (me?.email !== who) return;
    if (email === who) mine = { ...next, email };
    cv = null;
    clearDraft();
    if (target) showEdited(email, next.fullName);
    else showDone();
  } catch (error) {
    if (me?.email !== who) return;
    if (closed() && !target) return showClosed();
    if (error.deleted) {
      byId("send-error").textContent = "This application has been deleted, so your changes were not saved.";
      return;
    }
    if (error.newer) {
      if (target) editing = error.newer;
      else mine = error.newer;
      refreshCv();
      warnNewer();
      label = button.textContent;
      return;
    }
    byId("send-error").textContent = target
      ? "Your changes were not saved. " + (error.code === "permission-denied" ? "Reload the page and try again." : "Check your internet connection and try again.")
      : error.code === "permission-denied"
      ? "Your application was not sent. Reload the page and try again. Your answers are still here."
      : "Your application was not sent. Check your internet connection and try again. Your answers are still here.";
  } finally {
    sending = false;
    button.disabled = false;
    if (button.textContent === "Sending…") button.textContent = label; // unless the form now shows something else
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
  const rows = [["Email", data.email], ...QUESTIONS.map(q => [q.label, q.id === "phone" ? showPhone(data.phone) : data[q.id]]), ["CV", data.cvName]];
  return rows.filter(row => row[1]).flatMap(([label, value]) => [el("dt", {}, label), el("dd", {}, value)]);
}
// The dashes also stop Google Sheets from reading the phone as a number and dropping its first 0.
const showPhone = phone => String(phone ?? "").replace(/^(02)(\d{3})(\d{4})$/, "$1-$2-$3").replace(/^(0\d{2})(\d{3})(\d{3,4})$/, "$1-$2-$3");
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
  clearTimeout(window.slowLoad);
  const now = ++visit;
  stopList?.();
  stopList = undefined;
  me = mine = cv = editing = null;
  showEditing();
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
  showMine();
  if (admin) {
    byId("tabs").hidden = false;
    startList();
    openTab("list");
  }
});
// The signed-in person's own part of the page.
function showMine() {
  if (!me.tbs) {
    byId("gate-text").replaceChildren("You're signed in as ", el("b", {}, me.email), ". Only TBS accounts ending in ", el("b", {}, "@" + DOMAIN), " can apply.");
    show("gate");
  } else if (mine && !(readDraft() && !closed())) showDone();
  else if (closed()) showClosed();
  else showForm();
}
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
  if (sending) return;
  if (editing) {
    editing = null;
    showEditing();
    showMine();
  }
  byId("edited").textContent = "";
  byId("admin").hidden = name !== "list";
  byId("public").hidden = name === "list";
  for (const button of document.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", String(button.dataset.tab === name));
}
for (const button of document.querySelectorAll("[data-tab]")) button.onclick = () => openTab(button.dataset.tab);

// Admins edit with the same form and checks as applicants, also after the deadline. Unsaved changes stay in this tab.
function editPerson(person) {
  openTab("form");
  editing = person;
  showEditing();
  showForm();
  for (const button of document.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", "false");
  top("editing-title");
}
function showEditing() {
  byId("editing").hidden = !editing;
  byId("own").hidden = !!editing;
  byId("editing-title").textContent = editing ? "Editing " + editing.fullName + "'s application" : "";
}
function showEdited(email, name) {
  sending = false;
  openTab("list");
  byId("edited").textContent = "Saved your changes to " + name + "'s application.";
  const card = [...byId("people").children].find(node => node.dataset.email === email);
  if (card) { card.open = true; card.scrollIntoView({ block: "center" }); }
}

// Deletes the application and every CV part together, so no file is left behind.
async function deletePerson(person, button) {
  const who = me.email;
  if (!confirm("Delete " + person.fullName + "'s application" + (person.cvParts ? " and CV" : "") + "? This can't be undone.")) return;
  button.disabled = true;
  button.textContent = "Deleting…";
  byId("edited").textContent = "";
  try {
    await runTransaction(db, async transaction => {
      transaction.delete(doc(applications, person.email));
      for (let i = 0; i < CV_PARTS; i++) transaction.delete(doc(applications, person.email, "cv", String(i)));
    });
    if (me?.email !== who) return;
    if (person.email === who) { mine = null; showMine(); }
    byId("edited").textContent = "Deleted " + person.fullName + "'s application.";
    byId("edited").scrollIntoView({ block: "center" });
  } catch {
    button.disabled = false;
    button.textContent = "Delete failed. Try again";
  }
}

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
        el("span", {}, ranks(person).map((name, i) => name && (i + 1) + ". " + name).filter(Boolean).join("  "))),
      el("dl", {}, ...details(person), el("dt", {}, "Sent"), el("dd", {}, time.format(sent(person)))));
    card.dataset.email = person.email;
    card.append(el("div", { className: "file-buttons" },
      el("button", { type: "button", className: "secondary", onclick: () => editPerson(person) }, "Edit"),
      person.cvParts ? el("button", { type: "button", className: "secondary", onclick: event => downloadCv(person, event.target) }, "Download CV") : null,
      el("button", { type: "button", className: "link delete", onclick: event => deletePerson(person, event.target) }, "Delete")));
    // Only https links become clickable.
    if (/^https:\/\//.test(person.portfolio || "")) [...card.querySelectorAll("dd")].find(dd => dd.textContent === person.portfolio)
      ?.replaceChildren(el("a", { href: person.portfolio, target: "_blank", rel: "noopener noreferrer" }, person.portfolio));
    return card;
  }));
  if (!list.length) byId("people").append(el("p", { className: "card" }, people.length ? "Nobody has chosen " + filter + " yet." : "No applications yet."));
}

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// The file comes from an applicant, so it is only ever saved, never opened inside this site.
async function downloadCv(person, button) {
  button.disabled = true;
  button.textContent = "Downloading…";
  try {
    const parts = await Promise.all(Array.from({ length: person.cvParts }, (_, i) => getDoc(doc(applications, person.email, "cv", String(i)))));
    if (parts.some(part => !part.exists())) throw new Error("missing part");
    saveFile(new Blob(parts.map(part => part.data().data.toUint8Array()), { type: "application/pdf" }),
      "CV - " + person.fullName.replace(/[\\/:*?"<>|\p{Cc}]/gu, " ").trim() + ".pdf");
    button.textContent = "Download CV";
  } catch { button.textContent = "Download failed. Try again"; }
  button.disabled = false;
}

// A cell that starts with = + - @ would run as a formula in a spreadsheet, so it gets a leading apostrophe.
const cell = value => { const text = String(value ?? ""); return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"'; };
function csv() {
  const head = ["Sent", "Email", ...QUESTIONS.map(q => q.label), "CV"];
  const rows = people.map(p => [time.format(sent(p)), p.email, ...QUESTIONS.map(q => q.id === "phone" ? showPhone(p.phone) : p[q.id]), p.cvName]);
  return "\ufeff" + [head, ...rows].map(row => row.map(cell).join(",")).join("\r\n");
}
byId("download").onclick = () => saveFile(new Blob([csv()], { type: "text/csv;charset=utf-8" }), "tubc-2027-head-applications.csv");

buildForm();
