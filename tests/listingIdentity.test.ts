import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeHttpsUrlWithInfo, previewFlexibleImport, applyImportPreview } from "../src/lib/jobService.ts";

test("Glassdoor listing IDs survive without email tokens", () => {
  for (const host of ["www.glassdoor.com", "glassdoor.co.uk"]) {
    const base = "https://" + host + "/job-listing/example.htm";
    for (const id of ["12345", "67890"]) {
      assert.deepEqual(sanitizeHttpsUrlWithInfo(base + "?trk=example&jl=" + id + "&otpToken=dummy#test"),
        {url: base + "?jl=" + id, fallbackWarning: false});
    }
    for (const invalid of ["jl=abc", "jl=1&jl=2", "jl=0", "jl=123.4"]) {
      assert.deepEqual(sanitizeHttpsUrlWithInfo(base + "?" + invalid), {url: base, fallbackWarning: true});
    }
  }
  for (const base of ["https://exampleglassdoor.com/job-listing/test","https://glassdoor.com.example.org/job-listing/test","https://glassdoor.com/other"]) {
    assert.equal(sanitizeHttpsUrlWithInfo(base + "?jl=123").url, base);
  }
});

test("future revisions cannot authorize a current assessment on insert or enrichment", () => {
  const batch = (revision: number) => JSON.stringify({schemaVersion: 1, jobs: [{
    id:"test", title:"Example", company:"Example", source:"Manual", location:"Unknown",
    quality:"full", eligibility:"eligible", score:90, coverage:90, profileRevision:revision
  }]});
  const insert = (rev: number) => applyImportPreview([], previewFlexibleImport(batch(rev), []), 2).nextJobs;
  assert.equal(insert(3)[0].stale, true);
  const current = insert(2);
  assert.equal(current[0].stale, false);
  const enriched = applyImportPreview(current, previewFlexibleImport(batch(3), current), 2);
  assert.equal(enriched.nextJobs[0].stale, true);
});
