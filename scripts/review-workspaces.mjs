// Offline comparison only. Never writes files or contacts a server.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

function read(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const ws = data.workspace ?? data.payload ?? data;
  if (!ws.profile || !Array.isArray(ws.jobs)) throw Error("Expected one workspace per file");
  return ws;
}
const [, , guest, google] = process.argv;
const left = read(guest), right = read(google);
for (const field of ["profile.evidenceItems", "jobs", "applicationEvents", "trial.timeLogs", "trial.batches"]) {
  const index = (ws) => {
    const records = new Map();
    for (const row of field.split(".").reduce((obj, key) => obj?.[key], ws) ?? []) {
      if (!row.id || (records.has(row.id) && !isDeepStrictEqual(records.get(row.id), row))) {
        throw Error("Resolve missing or conflicting IDs in " + field + " before proceeding");
      }
      records.set(row.id, row);
    }
    return records;
  };
  const a = index(left), b = index(right);
  const report = { identical: 0, guestOnly: [], googleOnly: [], conflicts: [] };
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (!a.has(id)) report.googleOnly.push(id);
    else if (!b.has(id)) report.guestOnly.push(id);
    else if (!isDeepStrictEqual(a.get(id), b.get(id))) report.conflicts.push(id);
    else report.identical++;
  }
  console.log(field, JSON.stringify(report));
}
for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
  if (!isDeepStrictEqual(left[key], right[key])) console.log("Review", key);
}
