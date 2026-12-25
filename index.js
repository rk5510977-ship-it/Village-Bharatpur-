const { onDocumentCreated, onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
initializeApp();
const S = getFirestore().doc("stats/village");
const inc = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, FieldValue.increment(v)]));
const bucket = { Submitted: "pending", Pending: "pending", "In Progress": "inProgress", Resolved: "resolved" };

exports.onFamilyCreated = onDocumentCreated("families/{id}", e => {
  const d = e.data.data();
  return S.set(inc({ families: 1, members: d.memberCount, males: d.maleCount, females: d.femaleCount }), { merge: true });
});

exports.onComplaintCreated = onDocumentCreated("complaints/{id}", () =>
  S.set(inc({ complaints: 1, pending: 1 }), { merge: true }));

exports.onComplaintStatus = onDocumentUpdated("complaints/{id}", e => {
  const a = e.data.before.data().status, b = e.data.after.data().status;
  if (a === b) return null;
  const delta = {};
  delta[bucket[a]] = (delta[bucket[a]] || 0) - 1;
  delta[bucket[b]] = (delta[bucket[b]] || 0) + 1;
  return S.set(inc(delta), { merge: true });
});
