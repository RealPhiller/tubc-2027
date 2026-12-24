import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, onSnapshot, orderBy, query, runTransaction, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const firebaseConfig = {
  apiKey: "AIzaSyDfklg5XhpY2OAR34xLb5bHwJc5JzcVv5g",
  authDomain: "realphiller.github.io",
  projectId: "tubc-2027",
  storageBucket: "tubc-2027.firebasestorage.app",
  messagingSenderId: "1027304393926",
  appId: "1:1027304393926:web:32e8227211d680e130dbc7"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const slots = collection(db, "interviewSlots");
const bookings = collection(db, "interviewBookings");
const duration = 30 * 60 * 1000;
const zone = "Asia/Bangkok";
const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: zone });
const timeLabel = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long" });
const weekdayLabel = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short" });
const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" });
const byId = id => document.getElementById(id);
let isAdmin = false;
function status(message) {
  byId("status").textContent = isAdmin ? "" : message;
  if (isAdmin) toast(message);
  else if (message) byId("status").scrollIntoView({ block: "center" });
}
const booking = byId("booking");
const availability = byId("availability");
const today = dateKey.format(new Date());
let selectedDay = "";
let selectedSlot = "";
let allSlots = [];
let submitting = false;
let initialLoad = true;
let unsubscribeRoster;

function timeRange(ms) {
  return timeLabel.format(ms) + "–" + timeLabel.format(ms + duration);
}

// Builds an element. Text is always set as text, never as HTML, because guests type their own names.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on") || key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
}
const when = ms => shortDay.format(ms) + ", " + timeRange(ms);
const brief = ms => weekdayLabel.format(ms) + " " + dateLabel.format(ms) + ", " + timeLabel.format(ms);

function byDay(items) {
  const days = new Map();
  for (const item of items) {
    const key = dateKey.format(item.start);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(item);
  }
  return days;
}

// Moves the screen (and screen readers) to the next step without opening the phone keyboard.
function goTo(id) {
  const heading = byId(id);
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function render() {
  const open = allSlots.filter(slot => !slot.booked && slot.start > Date.now());
  const days = byDay(open);
  if (!days.has(selectedDay) && !submitting) selectedDay = "";

  byId("days").replaceChildren(...[...days].map(([key, daily]) => el("button", {
    type: "button", "aria-pressed": String(key === selectedDay),
    onclick: () => { selectedDay = key; selectedSlot = ""; render(); goTo("time-heading"); }
  }, el("span", {}, weekdayLabel.format(daily[0].start)), el("strong", {}, dateLabel.format(daily[0].start)),
    el("span", {}, daily.length + (daily.length === 1 ? " time" : " times")))));
  if (!days.size) {
    byId("days").append(el("p", { className: "empty" }, initialLoad ? "Loading times…"
      : "No interviews are open for booking yet. Please check back later."));
  }

  const daily = days.get(selectedDay) || [];
  byId("time-step").hidden = !daily.length;
  if (daily.length) byId("time-heading").textContent = "2. Choose a time on " + shortDay.format(daily[0].start);
  byId("times").replaceChildren(...daily.map(slot => el("button", {
    type: "button", "aria-pressed": String(slot.id === selectedSlot),
    onclick: () => { selectedSlot = slot.id; status(""); render(); goTo("selected"); }
  }, timeRange(slot.start))));

  const slot = daily.find(item => item.id === selectedSlot);
  booking.hidden = !submitting && !slot;
  if (slot) byId("selected").textContent = "3. Your details for " + brief(slot.start);
}

function showDone(start, name, email) {
  const stamp = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const times = [stamp(start), stamp(start + duration)];
  byId("done-time").replaceChildren(shortDay.format(start), el("br"), timeRange(start) + " (Bangkok time)");
  byId("done-person").textContent = name + " · " + email;
  byId("done-google").href = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" +
    encodeURIComponent("TUBC 2027 interview") + "&dates=" + times.join("/");
  const file = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TUBC 2027//Interviews//EN", "BEGIN:VEVENT",
    "UID:" + start + "@tubc-2027", "DTSTAMP:" + stamp(Date.now()), "DTSTART:" + times[0], "DTEND:" + times[1],
    "SUMMARY:TUBC 2027 interview", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  byId("done-file").href = "data:text/calendar;charset=utf-8," + encodeURIComponent(file);
  byId("steps").hidden = true;
  byId("done").hidden = false;
  goTo("done-title");
}

availability.elements.date.min = today;
render();

onSnapshot(query(slots, orderBy("start")), snapshot => {
  allSlots = snapshot.docs.map(item => ({
    id: item.id, start: item.data().start.toMillis(), booked: item.data().booked
  }));
  initialLoad = false;
  render();
  renderAdmin();
}, () => status("Could not load interview availability. Reload to try again."));

booking.onsubmit = async event => {
  event.preventDefault();
  if (submitting || !selectedSlot) return;
  const slot = allSlots.find(item => item.id === selectedSlot);
  if (!slot) return;
  const name = booking.elements.fullName.value.trim();
  const email = booking.elements.email.value.trim();
  if (!name || !email) {
    status("Enter your name and email address.");
    return;
  }
  submitting = true;
  booking.querySelector("button").disabled = true;
  booking.querySelector("button").textContent = "Booking…";
  try {
    await runTransaction(db, async transaction => {
      const slotRef = doc(slots, slot.id);
      const current = await transaction.get(slotRef);
      if (!current.exists() || current.data().booked || current.data().start.toMillis() <= Date.now()) {
        throw new Error("slot-unavailable");
      }
      transaction.update(slotRef, { booked: true });
      transaction.set(doc(bookings, slot.id), {
        name, email, start: current.data().start, createdAt: serverTimestamp()
      });
    });
    booking.reset();
    selectedSlot = "";
    status("");
    if (isAdmin) {
      toast("Booked " + name + " for " + brief(slot.start) + ".", mailLink({ name, email }, "Your TUBC 2027 interview",
        ["Your interview is on " + when(slot.start) + " (Bangkok time)."]));
    } else showDone(slot.start, name, email);
  } catch (error) {
    status(error.message === "slot-unavailable"
      ? "That slot is no longer available. Choose another time."
      : "Could not confirm the booking. Check your connection and try again.");
  } finally {
    submitting = false;
    booking.querySelector("button").disabled = false;
    booking.querySelector("button").textContent = "Confirm booking";
    render();
  }
};

const staff = byId("staff");
staff.onclick = async () => {
  staff.disabled = true;
  try {
    if (auth.currentUser) await signOut(auth);
    else await signInWithPopup(auth, new GoogleAuthProvider());
  } catch {
    status("Staff sign-in could not be completed.");
  } finally {
    staff.disabled = false;
  }
};

// ---------- Admin: manage bookings and times ----------
let tab = "bookings";
let roster = [];
const openDays = new Set();
const sheet = byId("sheet");

const action = (text, onclick, className = "", label = text) =>
  el("button", { type: "button", className, onclick, "aria-label": label }, text);
function dayTitle(ms) {
  const key = dateKey.format(ms);
  const word = key === dateKey.format(Date.now()) ? "Today · "
    : key === dateKey.format(Date.now() + 86400000) ? "Tomorrow · " : "";
  return word + shortDay.format(ms);
}

function mailLink(person, subject, lines) {
  const body = ["Hi " + person.name + ",", "", ...lines, "", "TUBC 2027"].join("\r\n");
  return "mailto:" + encodeURIComponent(person.email).replace("%40", "@") +
    "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
}

let toastTimer;
function toast(message, mail = "") {
  clearTimeout(toastTimer);
  byId("toast-text").textContent = message;
  byId("toast-link").hidden = !mail;
  if (mail) byId("toast-link").href = mail;
  byId("toast").hidden = !message;
  if (message && !mail) toastTimer = setTimeout(() => { byId("toast").hidden = true; }, 7000);
}
byId("toast-close").onclick = () => toast("");

function showTab(name) {
  tab = name;
  for (const button of byId("tabs").children) {
    button.setAttribute("aria-pressed", String(button.dataset.tab === name));
  }
  byId("admin-bookings").hidden = !isAdmin || name !== "bookings";
  byId("admin-times").hidden = !isAdmin || name !== "times";
  byId("book").hidden = isAdmin && name !== "add";
}
for (const button of byId("tabs").children) button.onclick = () => showTab(button.dataset.tab);

function personCard(person, past) {
  const label = text => text + " " + person.name;
  return el("article", { className: "card" },
    el("p", { className: "time" }, timeRange(person.start)),
    el("div", { className: "who" }, el("strong", {}, person.name), el("span", {}, person.email)),
    el("div", { className: "actions" },
      el("a", { className: "button", "aria-label": label("Email"), href: mailLink(person, "Your TUBC 2027 interview",
        ["Your interview is on " + when(person.start) + " (Bangkok time)."]) }, "Email"),
      past ? null : action("Move", () => moveSheet(person), "", label("Move")),
      action("Edit", () => editSheet(person), "", label("Edit")),
      past ? action("Delete", () => deletePastSheet(person), "danger", label("Delete"))
        : action("Cancel", () => cancelSheet(person), "danger", label("Cancel"))));
}

function dayGroups(items, past) {
  return [...byDay(items)].map(([, people]) => el("section", { className: "day" },
    el("h2", {}, dayTitle(people[0].start)), ...people.map(person => personCard(person, past))));
}

function renderAdmin() {
  if (!isAdmin) return;
  const now = Date.now();
  const upcoming = roster.filter(person => person.start + duration > now);
  const past = roster.filter(person => person.start + duration <= now).reverse();
  byId("tabs").querySelector("[data-tab=bookings]").textContent =
    "Bookings" + (upcoming.length ? " (" + upcoming.length + ")" : "");
  byId("roster").replaceChildren(...(upcoming.length ? dayGroups(upcoming, false)
    : [el("p", { className: "empty" }, "No upcoming interviews yet.")]));
  byId("past").hidden = !past.length;
  byId("past-roster").replaceChildren(...dayGroups(past, true));

  const names = new Map(roster.map(person => [person.id, person.name]));
  const days = byDay(allSlots.filter(slot => slot.start > now));
  byId("slot-list").replaceChildren(...(days.size ? [...days].map(([key, daily]) => {
    const free = daily.filter(slot => !slot.booked);
    const box = el("details", { className: "slots", open: openDays.has(key) },
      el("summary", {}, el("strong", {}, dayTitle(daily[0].start)),
        el("span", {}, free.length + " open · " + (daily.length - free.length) + " booked")),
      ...daily.map(slot => el("div", { className: "slot" },
        el("span", {}, timeRange(slot.start)),
        slot.booked ? el("span", { className: "taken" }, names.get(slot.id) || "Booked")
          : action("Remove", () => removeTimes([slot]), "", "Remove " + when(slot.start)))),
      free.length > 1 ? action("Remove all " + free.length + " open times", () => removeDaySheet(free), "danger") : null);
    box.ontoggle = () => { if (box.open) openDays.add(key); else openDays.delete(key); };
    return box;
  }) : [el("p", { className: "empty" }, "No times published yet. Add some above.")]));
}

// One small window for every question: a sheet from the bottom on phones, centred on computers.
function openSheet(title, ...content) {
  sheet.replaceChildren(
    el("div", { className: "sheet-head" }, el("h2", { id: "sheet-title" }, title),
      action("✕", () => sheet.close(), "", "Close")),
    ...content, el("p", { id: "sheet-error", role: "alert" }));
  if (!sheet.open) sheet.showModal();
}
sheet.onclick = event => { if (event.target === sheet) sheet.close(); };

const PROBLEMS = {
  "slot-unavailable": "That time was just taken. Choose another one.",
  "slot-booked": "Someone has just booked that time, so it was not removed.",
  "booking-gone": "This booking was already changed or cancelled. Close this and check the list.",
  "permission-denied": "The database refused this change. The new rules may not be published yet."
};
const explain = error => PROBLEMS[error.code] || PROBLEMS[error.message] ||
  "That didn't work. Check your connection and try again.";

async function save(work, done) {
  const buttons = [...sheet.querySelectorAll("button")].filter(button => !button.disabled);
  buttons.forEach(button => { button.disabled = true; });
  byId("sheet-error").textContent = "";
  try {
    await runTransaction(db, work);
    sheet.close();
    done();
  } catch (error) {
    if (sheet.open) byId("sheet-error").textContent = explain(error);
    else toast(explain(error));
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

async function readBooking(transaction, person) {
  const current = await transaction.get(doc(bookings, person.id));
  if (!current.exists()) throw new Error("booking-gone");
  return current.data();
}

function cancelBooking(person, keepTime) {
  return save(async transaction => {
    await readBooking(transaction, person);
    const slot = await transaction.get(doc(slots, person.id));
    transaction.delete(doc(bookings, person.id));
    if (!slot.exists()) return;
    if (keepTime) transaction.update(doc(slots, person.id), { booked: false });
    else transaction.delete(doc(slots, person.id));
  }, () => toast("Cancelled " + person.name + ". " + (keepTime ? "The time is open again." : "The time was removed."),
    mailLink(person, "Your TUBC 2027 interview was cancelled", [
      "Your interview on " + when(person.start) + " (Bangkok time) has been cancelled.", "",
      "You can choose another time here:", location.origin + location.pathname])));
}

const summary = person => el("p", { className: "summary" }, el("strong", {}, person.name), el("br"), when(person.start));

function cancelSheet(person) {
  openSheet("Cancel this interview?", summary(person),
    action("Cancel and reopen the time", () => cancelBooking(person, true), "danger-fill"),
    action("Cancel and remove the time", () => cancelBooking(person, false), "danger"),
    action("Keep the booking", () => sheet.close()));
}

function deletePastSheet(person) {
  openSheet("Delete this past interview?", summary(person),
    el("p", { className: "hint" }, "The name and email are removed for good."),
    action("Delete", () => save(async transaction => {
      await readBooking(transaction, person);
      transaction.delete(doc(bookings, person.id));
      transaction.delete(doc(slots, person.id));
    }, () => toast("Deleted " + person.name + ".")), "danger-fill"),
    action("Keep it", () => sheet.close()));
}

function moveSheet(person) {
  const days = byDay(allSlots.filter(slot => !slot.booked && slot.start > Date.now()));
  if (!days.size) {
    openSheet("Move " + person.name, summary(person), el("p", {}, "There are no open times. Add some first."),
      action("Add times", () => { sheet.close(); showTab("times"); }, "primary"));
    return;
  }
  let chosen = null;
  const grid = el("div", { className: "times" });
  const confirm = action("Choose a new time", () => save(async transaction => {
    const target = chosen;
    const current = await readBooking(transaction, person);
    const next = await transaction.get(doc(slots, target.id));
    const old = await transaction.get(doc(slots, person.id));
    if (!next.exists() || next.data().booked || next.data().start.toMillis() <= Date.now()) {
      throw new Error("slot-unavailable");
    }
    transaction.update(doc(slots, target.id), { booked: true });
    transaction.set(doc(bookings, target.id), {
      name: current.name, email: current.email, start: next.data().start, createdAt: serverTimestamp()
    });
    transaction.delete(doc(bookings, person.id));
    if (old.exists()) transaction.update(doc(slots, person.id), { booked: false });
  }, () => toast("Moved " + person.name + " to " + brief(chosen.start) + ".",
    mailLink(person, "Your TUBC 2027 interview has a new time", [
      "Your interview has moved.", "", "New time: " + when(chosen.start) + " (Bangkok time)",
      "Old time: " + when(person.start), "", "Please reply if the new time doesn't work for you."]))), "primary");
  confirm.disabled = true;
  confirm.removeAttribute("aria-label");
  const pick = el("select", {}, ...[...days].map(([key, daily]) =>
    new Option(dayTitle(daily[0].start) + " (" + daily.length + " open)", key)));
  function draw() {
    chosen = null;
    confirm.disabled = true;
    confirm.textContent = "Choose a new time";
    grid.replaceChildren(...days.get(pick.value).map(slot => {
      const button = action(timeRange(slot.start), () => {
        chosen = slot;
        for (const other of grid.children) other.setAttribute("aria-pressed", String(other === button));
        confirm.disabled = false;
        confirm.textContent = "Move to " + brief(slot.start);
      });
      button.setAttribute("aria-pressed", "false");
      return button;
    }));
  }
  pick.onchange = draw;
  draw();
  openSheet("Move " + person.name, el("p", { className: "summary" }, "Now: " + when(person.start)),
    el("label", {}, "New day", pick), grid, confirm);
}

function editSheet(person) {
  const name = el("input", { value: person.name, required: true, maxLength: 100, autocomplete: "off" });
  const email = el("input", { type: "email", value: person.email, required: true, maxLength: 254, autocomplete: "off" });
  const form = el("form", {}, el("label", {}, "Full name", name), el("label", {}, "Email", email),
    el("button", { className: "primary" }, "Save"));
  form.onsubmit = event => {
    event.preventDefault();
    const next = { name: name.value.trim(), email: email.value.trim() };
    if (!next.name || !next.email) return;
    save(async transaction => {
      await readBooking(transaction, person);
      transaction.update(doc(bookings, person.id), next);
    }, () => toast("Saved " + next.name + "."));
  };
  openSheet("Edit booking", form);
}

// One transaction per time: a time that was booked a second ago is kept, and the others still go.
async function removeTimes(list) {
  let removed = 0;
  let problem = "";
  for (const slot of list) {
    try {
      await runTransaction(db, async transaction => {
        const current = await transaction.get(doc(slots, slot.id));
        if (!current.exists()) return;
        if (current.data().booked) throw new Error("slot-booked");
        transaction.delete(doc(slots, slot.id));
      });
      removed++;
    } catch (error) {
      problem = explain(error);
    }
  }
  toast([removed ? "Removed " + removed + (removed === 1 ? " time." : " times.") : "", problem].filter(Boolean).join(" "));
}

function removeDaySheet(free) {
  openSheet("Remove " + free.length + " open times?",
    el("p", { className: "summary" }, shortDay.format(free[0].start)),
    el("p", { className: "hint" }, "Booked interviews on this day stay."),
    action("Remove them", () => { sheet.close(); removeTimes(free); }, "danger-fill"),
    action("Keep them", () => sheet.close()));
}

onAuthStateChanged(auth, async user => {
  unsubscribeRoster?.();
  isAdmin = false;
  roster = [];
  for (const id of ["roster", "past-roster", "slot-list", "sheet"]) byId(id).replaceChildren();
  sheet.close();
  toast("");
  status("");
  byId("tabs").hidden = true;
  document.body.classList.remove("managing");
  document.querySelector("h1").textContent = "Book an interview";
  staff.textContent = user ? "Sign out" : "Admin sign-in";
  byId("steps").hidden = false;
  byId("done").hidden = true;
  showTab("bookings");
  if (!user?.emailVerified || !user.email) return;
  try {
    const email = user.email.toLowerCase();
    const allowed = email === "puripat_rob67@tbs.tu.ac.th" ||
      (await getDoc(doc(db, "members", email))).data()?.role === "admin";
    if (auth.currentUser?.uid !== user.uid) return;
    if (!allowed) {
      status("A tracker admin account is required to manage interviews.");
      return;
    }
    isAdmin = true;
    byId("tabs").hidden = false;
    document.body.classList.add("managing");
    document.querySelector("h1").textContent = "Interviews";
    showTab("bookings");
    renderAdmin();
    unsubscribeRoster = onSnapshot(query(bookings, orderBy("start")), snapshot => {
      roster = snapshot.docs.map(item => {
        const { start, name, email: address } = item.data();
        return { id: item.id, start: start.toMillis(), name, email: address };
      });
      renderAdmin();
    }, () => status("Could not load the booking list. Reload to try again."));
  } catch {
    status("Could not verify your staff access.");
  }
});

for (const field of [availability.elements.start, availability.elements.end]) {
  for (let minutes = 0; minutes < 1440; minutes += 30) {
    const value = String(Math.floor(minutes / 60)).padStart(2, "0") + ":" +
      String(minutes % 60).padStart(2, "0");
    field.add(new Option(value, value));
  }
}
availability.elements.start.value = "09:00";
availability.elements.end.value = "12:00";
function updatePublishLabel() {
  const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const count = (minutes(availability.elements.end.value) - minutes(availability.elements.start.value)) / 30;
  availability.querySelector("button").textContent = count > 0 ? "Publish up to " + count + " slots" : "Choose a later end time";
  availability.querySelector("button").disabled = count <= 0;
}
availability.onchange = updatePublishLabel;
updatePublishLabel();

availability.onsubmit = async event => {
  event.preventDefault();
  const { date, start, end } = availability.elements;
  const startMs = Date.parse(date.value + "T" + start.value + ":00+07:00");
  const endMs = Date.parse(date.value + "T" + end.value + ":00+07:00");
  if (!(startMs > Date.now() && endMs > startMs) || startMs % duration || endMs % duration) {
    status("Choose a future date and a time range in 30-minute increments.");
    return;
  }
  const button = availability.querySelector("button");
  button.disabled = true;
  try {
    const created = await runTransaction(db, async transaction => {
      const missing = [];
      for (let ms = startMs; ms < endMs; ms += duration) {
        const ref = doc(slots, String(ms));
        if (!(await transaction.get(ref)).exists()) missing.push({ ms, ref });
      }
      for (const { ms, ref } of missing) {
        transaction.set(ref, { start: Timestamp.fromMillis(ms), booked: false });
      }
      return missing.length;
    });
    openDays.add(date.value);
    renderAdmin();
    status(created ? "Published " + created + (created === 1 ? " slot." : " slots.") : "All slots were already published.");
  } catch {
    status("Could not publish availability. Try again.");
  } finally {
    button.disabled = false;
  }
};
