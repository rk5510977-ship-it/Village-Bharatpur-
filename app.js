import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithPopup, linkWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, collection, addDoc, setDoc, updateDoc, runTransaction, onSnapshot, query, orderBy, serverTimestamp, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app), db = getFirestore(app), storage = getStorage(app);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX_BYTES = 5 * 1024 * 1024;
const STATUSES = ["Submitted", "Pending", "In Progress", "Resolved"];
const MAPS_RE = /^https:\/\/(maps\.app\.goo\.gl|www\.google\.com\/maps|maps\.google\.com)\//;
const fmtDate = t => t?.toDate ? t.toDate().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "just now";
const checkPhotos = files => { if ([...files].some(f => !f.type.startsWith("image/") || f.size > MAX_BYTES)) throw new Error("Each photo must be an image under 5 MB."); };

// Every visitor gets an anonymous session so records have an owner.
// Google sign-in upgrades that same session, so the uid (and ownership) stays.
const ready = new Promise(resolve => onAuthStateChanged(auth, u => { if (u) resolve(u); else signInAnonymously(auth); }));
const verified = u => !!u && u.providerData.length > 0;

const signinBtn = $("#signin");
onAuthStateChanged(auth, u => { signinBtn.textContent = verified(u) ? "Signed in" : "Sign in"; signinBtn.disabled = verified(u); });
signinBtn.onclick = async () => {
  const u = await ready, provider = new GoogleAuthProvider();
  try { await linkWithPopup(u, provider); }
  catch (e) {
    if (e.code === "auth/credential-already-in-use") await signInWithPopup(auth, provider);
    else if (e.code !== "auth/popup-closed-by-user") alert(e.message);
  }
};

// Public statistics, written only by Cloud Functions.
onSnapshot(doc(db, "stats", "village"), s => {
  const d = s.data() || {};
  for (const k of ["families", "members", "males", "females", "complaints", "pending", "inProgress", "resolved"]) $("#stat-" + k).textContent = d[k] ?? 0;
});

// Family registration
const membersEl = $("#members");
function addMember() {
  const row = document.createElement("div");
  row.className = "member";
  row.innerHTML = `<input name="mName" placeholder="Full name" required maxlength="80" aria-label="Member name">
    <input name="mAge" type="number" min="0" max="120" placeholder="Age" required aria-label="Age">
    <input name="mRel" placeholder="Relationship to head" required maxlength="40" aria-label="Relationship">
    <select name="mGender" aria-label="Gender, optional"><option value="">Gender (optional)</option><option>Male</option><option>Female</option><option>Other</option></select>
    <button type="button" class="link">Remove</button>`;
  row.querySelector("button").onclick = () => row.remove();
  membersEl.append(row);
}
addMember();
$("#add-member").onclick = addMember;

$("#family-form").onsubmit = async e => {
  e.preventDefault();
  const f = e.target, msg = $("#family-msg"), btn = f.querySelector("[type=submit]");
  if (f.website.value) return; // honeypot: bots fill hidden fields
  btn.disabled = true; msg.textContent = "Saving…";
  try {
    const u = await ready, fd = new FormData(f);
    const members = [...membersEl.children].map(r => ({
      name: r.querySelector('[name="mName"]').value.trim(),
      age: Number(r.querySelector('[name="mAge"]').value),
      relationship: r.querySelector('[name="mRel"]').value.trim(),
      gender: r.querySelector('[name="mGender"]').value || null
    }));
    const mobile = fd.get("mobile").trim();
    if (!/^[6-9]\d{9}$/.test(mobile)) throw new Error("Enter a valid 10-digit mobile number.");
    await addDoc(collection(db, "families"), {
      ownerUid: u.uid, headName: fd.get("headName").trim(), fatherOrHusband: fd.get("fatherOrHusband").trim(),
      houseNo: fd.get("houseNo").trim(), address: fd.get("address").trim(), mobile,
      members, memberCount: members.length + 1,
      maleCount: members.filter(m => m.gender === "Male").length,
      femaleCount: members.filter(m => m.gender === "Female").length,
      createdAt: serverTimestamp()
    });
    f.reset(); membersEl.replaceChildren(); addMember();
    msg.textContent = "Family registered. Thank you.";
  } catch (err) { msg.textContent = err.message; }
  finally { btn.disabled = false; }
};

// Complaint IDs such as BHR-2026-0001, from a transactional counter
async function nextComplaintId() {
  const c = doc(db, "counters", "complaints");
  const n = await runTransaction(db, async t => {
    const s = await t.get(c), next = (s.exists() ? s.data().count : 0) + 1;
    t.set(c, { count: next });
    return next;
  });
  return `BHR-${new Date().getFullYear()}-${String(n).padStart(4, "0")}`;
}

// Complaint form
const cForm = $("#complaint-form");
$("#locate").onclick = () => navigator.geolocation?.getCurrentPosition(p => {
  cForm.mapsUrl.value = `https://www.google.com/maps?q=${p.coords.latitude},${p.coords.longitude}`;
  $("#locate-msg").textContent = "Location added from your phone.";
}, () => { $("#locate-msg").textContent = "Location permission was denied. Paste a Google Maps link instead."; });

cForm.onsubmit = async e => {
  e.preventDefault();
  if (cForm.website.value) return;
  const msg = $("#complaint-msg"), btn = cForm.querySelector("[type=submit]");
  btn.disabled = true; msg.textContent = "Submitting…";
  try {
    const u = await ready, fd = new FormData(cForm), files = [...cForm.photos.files].slice(0, 4);
    const mapsUrl = fd.get("mapsUrl").trim();
    if (mapsUrl && !MAPS_RE.test(mapsUrl)) throw new Error("The map link must be a Google Maps link.");
    if (!files.length) throw new Error("Add at least one photo of the problem.");
    checkPhotos(files);
    const id = await nextComplaintId(), photos = [];
    for (const [i, file] of files.entries()) {
      const r = ref(storage, `complaints/${id}/${i + 1}.jpg`);
      await uploadBytes(r, file, { contentType: file.type });
      photos.push(await getDownloadURL(r));
    }
    const now = serverTimestamp();
    await setDoc(doc(db, "complaints", id), {
      id, ownerUid: u.uid, publicName: fd.get("publicName").trim() || "A village resident",
      category: fd.get("category"), description: fd.get("description").trim(), location: fd.get("location").trim(),
      mapsUrl, photos, status: "Submitted", flags: 0, createdAt: now, lastUpdatedAt: now
    });
    // The complainant's real name stays private to them.
    await setDoc(doc(db, "complaint_private", id), { ownerUid: u.uid, complainantName: fd.get("complainantName").trim() });
    cForm.reset();
    msg.textContent = `Complaint ${id} is now public.`;
  } catch (err) { msg.textContent = err.message; }
  finally { btn.disabled = false; }
};

// Public feed with filters
const feedEl = $("#feed"), filters = { cat: $("#f-cat"), status: $("#f-status"), q: $("#f-q") };
let all = [];
onSnapshot(query(collection(db, "complaints"), orderBy("createdAt", "desc")), snap => { all = snap.docs.map(d => d.data()); render(); });
Object.values(filters).forEach(el => el.addEventListener("input", render));

function render() {
  const cat = filters.cat.value, st = filters.status.value, q = filters.q.value.trim().toLowerCase();
  const open = new Set([...feedEl.querySelectorAll("details[open]")].map(d => d.dataset.id));
  const rows = all.filter(c => (!cat || c.category === cat) && (!st || c.status === st) &&
    (!q || `${c.id} ${c.location} ${c.description}`.toLowerCase().includes(q)));
  $("#feed-count").textContent = `${rows.length} of ${all.length} complaints shown`;
  feedEl.innerHTML = rows.map(card).join("") || `<p class="empty">No complaints match. Try another filter, or report a new problem.</p>`;
  open.forEach(id => feedEl.querySelector(`details[data-id="${CSS.escape(id)}"]`)?.setAttribute("open", ""));
}

function card(c) {
  const sClass = "s-" + c.status.replace(/\s/g, "-");
  return `<article class="complaint" id="${esc(c.id)}">
    <header><span class="cid">${esc(c.id)}</span><span class="status ${sClass}">${esc(c.status)}</span></header>
    <div class="photos">${c.photos.map(p => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="Photo of ${esc(c.category)}" loading="lazy"></a>`).join("")}</div>
    <h3>${esc(c.category)}</h3>
    <p>${esc(c.description)}</p>
    <p class="meta">${esc(c.location)}</p>
    <p class="meta">Reported ${fmtDate(c.createdAt)} by ${esc(c.publicName)}</p>
    ${c.mapsUrl ? `<p><a href="${esc(c.mapsUrl)}" target="_blank" rel="noopener">Open location in Google Maps</a></p>` : ""}
    <details data-id="${esc(c.id)}"><summary>Progress updates and comments</summary>
      <div class="thread"></div>
      <form class="inline" data-kind="update" data-id="${esc(c.id)}">
        <strong>Post a progress update (signed-in residents)</strong>
        <input name="by" placeholder="Your name" maxlength="40">
        <select name="status">${STATUSES.map(s => `<option ${s === c.status ? "selected" : ""}>${s}</option>`).join("")}</select>
        <textarea name="text" maxlength="1000" placeholder="What changed?"></textarea>
        <input name="photo" type="file" accept="image/*" capture="environment">
        <button class="btn small dark" type="submit">Post update</button>
        <p class="msg"></p>
      </form>
      <form class="inline" data-kind="comment" data-id="${esc(c.id)}">
        <input name="author" placeholder="Your name (optional)" maxlength="40">
        <textarea name="text" maxlength="500" required placeholder="Add a comment"></textarea>
        <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
        <button class="btn small dark" type="submit">Post comment</button>
        <p class="msg"></p>
      </form>
    </details>
    <button class="link flag" data-kind="complaint" data-id="${esc(c.id)}">Report inappropriate content</button>
  </article>`;
}

// Load a complaint's history only when it is opened
const subs = new Map();
feedEl.addEventListener("toggle", e => {
  const d = e.target;
  if (!d.open) return;
  const id = d.dataset.id, box = d.querySelector(".thread");
  (subs.get(id) || []).forEach(unsub => unsub());
  const state = { updates: [], comments: [] };
  const paint = () => {
    const items = [
      ...state.updates.map(x => `<div class="update"><strong>${x.status ? esc(x.status) : "Update"}</strong> by ${esc(x.by)} <span class="meta">${fmtDate(x.createdAt)}</span>
        <p>${esc(x.text)}</p>${(x.photos || []).map(p => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="Update photo" loading="lazy" style="max-width:260px"></a>`).join("")}</div>`),
      ...state.comments.map(x => `<div class="comment"><strong>${esc(x.name)}</strong> <span class="meta">${fmtDate(x.createdAt)}</span>
        <p>${esc(x.text)}</p><button class="link flag" data-kind="comment" data-id="${esc(id)}" data-cid="${esc(x.id)}">Report</button></div>`)
    ];
    box.innerHTML = items.join("") || `<p class="meta">No updates or comments yet.</p>`;
  };
  subs.set(id, [
    onSnapshot(query(collection(db, "complaints", id, "updates"), orderBy("createdAt")), s => { state.updates = s.docs.map(x => x.data()); paint(); }),
    onSnapshot(query(collection(db, "complaints", id, "comments"), orderBy("createdAt")), s => { state.comments = s.docs.map(x => ({ id: x.id, ...x.data() })); paint(); })
  ]);
}, true);

feedEl.addEventListener("submit", e => { e.preventDefault(); postThread(e.target); });

async function postThread(f) {
  const id = f.dataset.id, msg = f.querySelector(".msg"), btn = f.querySelector("button");
  if (f.website?.value) return;
  const u = await ready;
  btn.disabled = true;
  try {
    if (f.dataset.kind === "comment") {
      const text = f.text.value.trim();
      if (text.length < 2 || text.length > 500) throw new Error("Comments must be 2 to 500 characters.");
      await addDoc(collection(db, "complaints", id, "comments"), {
        name: f.author.value.trim() || "A village resident", byUid: u.uid, text, flags: 0, createdAt: serverTimestamp()
      });
      f.text.value = "";
    } else {
      if (!verified(u)) throw new Error("Sign in with Google to post a progress update.");
      const status = f.status.value, text = f.text.value.trim(), file = f.photo.files[0], photos = [];
      if (file) {
        checkPhotos([file]);
        const r = ref(storage, `updates/${id}/${Date.now()}.jpg`);
        await uploadBytes(r, file, { contentType: file.type });
        photos.push(await getDownloadURL(r));
      }
      const now = serverTimestamp();
      // Updates are append-only; the complaint's status follows the newest one.
      await addDoc(collection(db, "complaints", id, "updates"), {
        by: f.by.value.trim() || "A verified resident", byUid: u.uid, type: "update", status, text, photos, createdAt: now
      });
      await updateDoc(doc(db, "complaints", id), { status, lastUpdatedAt: now });
      f.text.value = ""; f.photo.value = "";
    }
    msg.textContent = "Posted. Thank you.";
  } catch (err) { msg.textContent = err.message; }
  finally { btn.disabled = false; }
}

// Report inappropriate content: counts flags, nothing is hidden or deleted
feedEl.addEventListener("click", async e => {
  const b = e.target.closest(".flag");
  if (!b) return;
  await ready;
  const target = b.dataset.kind === "comment"
    ? doc(db, "complaints", b.dataset.id, "comments", b.dataset.cid)
    : doc(db, "complaints", b.dataset.id);
  await updateDoc(target, { flags: increment(1) });
  b.textContent = "Reported"; b.disabled = true;
});
