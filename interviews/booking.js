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
const monthLabel = new Intl.DateTimeFormat("en", { timeZone: "UTC", month: "long", year: "numeric" });
const dayLabel = new Intl.DateTimeFormat("en", { timeZone: zone, dateStyle: "full" });
const timeLabel = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
const byId = id => document.getElementById(id);
const status = message => { byId("status").textContent = message; };
const booking = byId("booking");
const availability = byId("availability");
const today = dateKey.format(new Date());
let month = new Date(today.slice(0, 7) + "-01T00:00:00Z");
let selectedDay = "";
let selectedSlot = "";
let allSlots = [];
let submitting = false;
let changedMonth = false;
let unsubscribeRoster;

function timeRange(ms) {
  return timeLabel.format(ms) + "–" + timeLabel.format(ms + duration);
}

function chooseSlot(slot) {
  selectedSlot = slot.id;
  byId("selected").textContent = timeRange(slot.start);
  render();
  booking.elements.fullName.focus();
}

function render() {
  const prefix = month.toISOString().slice(0, 7);
  const open = allSlots.filter(slot => !slot.booked && slot.start > Date.now());
  const days = new Set(open.map(slot => dateKey.format(slot.start)));
  const calendar = byId("calendar");
  calendar.replaceChildren();
  byId("month").textContent = monthLabel.format(month);

  for (const weekday of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    const label = document.createElement("span");
    label.textContent = weekday;
    calendar.append(label);
  }
  for (let i = 0; i < (month.getUTCDay() + 6) % 7; i++) {
    calendar.append(document.createElement("span"));
  }
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  for (let day = 1; day <= last; day++) {
    const key = prefix + "-" + String(day).padStart(2, "0");
    const cell = document.createElement(days.has(key) ? "button" : "span");
    cell.textContent = day;
    if (days.has(key)) {
      cell.type = "button";
      cell.setAttribute("aria-label", dayLabel.format(new Date(key + "T12:00:00+07:00")));
      cell.setAttribute("aria-pressed", String(key === selectedDay));
      cell.onclick = () => {
        selectedDay = key;
        selectedSlot = "";
        render();
        byId("dates").open = false;
        byId("times").querySelector("button")?.focus();
      };
    }
    calendar.append(cell);
  }

  byId("date-heading").textContent = selectedDay
    ? dayLabel.format(new Date(selectedDay + "T12:00:00+07:00")) : "Available times";
  const times = byId("times");
  times.replaceChildren();
  const daily = open.filter(slot => dateKey.format(slot.start) === selectedDay);
  for (const slot of daily) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = timeRange(slot.start);
    button.setAttribute("aria-pressed", String(slot.id === selectedSlot));
    button.onclick = () => chooseSlot(slot);
    times.append(button);
  }
  if (!daily.length) {
    times.textContent = selectedDay ? "No times remain on this date." :
      [...days].some(day => day.startsWith(prefix)) ? "Select a date on the calendar." :
      open.length ? "Choose another date to see more times." : "No interviews are open for booking yet. Please check back later.";
  }
  booking.hidden = !submitting && !daily.some(slot => slot.id === selectedSlot);
}

function moveMonth(offset) {
  changedMonth = true;
  month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
  selectedDay = "";
  selectedSlot = "";
  render();
}

byId("previous").onclick = () => moveMonth(-1);
byId("next").onclick = () => moveMonth(1);
availability.elements.date.min = today;
render();

let initialLoad = true;
onSnapshot(query(slots, orderBy("start")), snapshot => {
  allSlots = snapshot.docs.map(item => ({
    id: item.id, start: item.data().start.toMillis(), booked: item.data().booked
  }));
  if (initialLoad) {
    initialLoad = false;
    const first = allSlots.find(slot => !slot.booked && slot.start > Date.now());
    if (first && !changedMonth) {
      selectedDay = dateKey.format(first.start);
      month = new Date(selectedDay.slice(0, 7) + "-01T00:00:00Z");
    }
    status("");
  }
  render();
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
  status("Confirming your booking…");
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
    status("Booked for " + dayLabel.format(slot.start) + ", " + timeRange(slot.start) + " Bangkok time.");
  } catch (error) {
    status(error.message === "slot-unavailable"
      ? "That slot is no longer available. Choose another time."
      : "Could not confirm the booking. Check your connection and try again.");
  } finally {
    submitting = false;
    booking.querySelector("button").disabled = false;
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

onAuthStateChanged(auth, async user => {
  unsubscribeRoster?.();
  byId("admin").hidden = true;
  document.querySelector("h1").textContent = "Book an interview";
  byId("roster").replaceChildren();
  staff.textContent = user ? "Sign out" : "Admin sign-in";
  if (!user?.emailVerified || !user.email) return;
  try {
    const email = user.email.toLowerCase();
    const isAdmin = email === "puripat_rob67@tbs.tu.ac.th" ||
      (await getDoc(doc(db, "members", email))).data()?.role === "admin";
    if (auth.currentUser?.uid !== user.uid) return;
    if (!isAdmin) {
      status("A tracker admin account is required to manage interviews.");
      return;
    }
    byId("admin").hidden = false;
    document.querySelector("h1").textContent = "Interview schedule";
    unsubscribeRoster = onSnapshot(query(bookings, orderBy("start")), snapshot => {
      const items = snapshot.docs.map(item => {
        const { start, name, email } = item.data();
        const row = document.createElement("li");
        const ms = start.toMillis();
        row.textContent = dayLabel.format(ms) + ", " + timeRange(ms) + " · " + name + " (" + email + ")";
        return row;
      });
      byId("roster").replaceChildren(...items);
      if (!items.length) {
        const row = document.createElement("li");
        row.textContent = "No bookings yet.";
        byId("roster").append(row);
      }
    }, () => status("Could not load the staff booking list."));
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
    changedMonth = true;
    month = new Date(date.value.slice(0, 7) + "-01T00:00:00Z");
    selectedDay = date.value;
    selectedSlot = "";
    render();
    status(created ? "Published " + created + (created === 1 ? " slot." : " slots.") : "All slots were already published.");
  } catch {
    status("Could not publish availability. Try again.");
  } finally {
    button.disabled = false;
  }
};
