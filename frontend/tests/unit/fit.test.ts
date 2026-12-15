/**
 * Runs on Node's built-in test runner, so it needs no test dependency:
 *   npx -y tsx --test tests/unit/fit.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { assessFit, coverage } from "../../lib/utils/fit";
import type { Candidate, Requirement } from "../../lib/api/contracts/recruitment";

const requirement = {
  id: "req-1",
  reference: "RQ-26-0000001",
  title: "Senior Python Developer",
  clientName: "Client",
  location: "Austin, TX",
  remote: false,
  employmentType: "CONTRACT",
  status: "OPEN",
  priority: "MEDIUM",
  openings: 1,
  submittedCount: 0,
  minExperienceYears: 5,
  skills: ["Python", "Django"],
  rateMin: null,
  rateMax: null,
  currency: "USD",
  createdAt: "2026-12-08T00:00:00.000Z",
  targetCloseDate: null,
  ownerName: null,
} as Requirement;

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: "c-1",
    firstName: "A",
    lastName: "B",
    email: "a@b.dev",
    phone: null,
    headline: null,
    location: "Austin, TX",
    avatarUrl: null,
    status: "NEW",
    matchScore: 75,
    experienceYears: null,
    skills: ["python"],
    workAuthorization: null,
    noticePeriodDays: null,
    source: "GITHUB",
    sourceUrl: null,
    sourcedAt: null,
    provenance: [],
    requirementId: "req-1",
    updatedAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  } as Candidate;
}

describe("assessFit", () => {
  it("matches skills case-insensitively, like the backend", () => {
    const fit = assessFit(candidate({ skills: [" PYTHON "] }), requirement);
    assert.deepEqual(fit.skills.listed, ["Python"]);
    assert.deepEqual(fit.skills.notListed, ["Django"]);
  });

  it("treats missing experience as unknown, never as below", () => {
    assert.equal(assessFit(candidate(), requirement).experience.state, "unknown");
    assert.equal(assessFit(candidate({ experienceYears: 3 }), requirement).experience.state, "below");
    assert.equal(assessFit(candidate({ experienceYears: 8 }), requirement).experience.state, "met");
  });

  it("only calls out an exact city match", () => {
    assert.equal(assessFit(candidate(), requirement).location.sameCity, true);
    assert.equal(assessFit(candidate({ location: "UT Austin" }), requirement).location.sameCity, false);
    assert.equal(assessFit(candidate({ location: null }), requirement).location.sameCity, false);
  });
});

describe("coverage", () => {
  it("counts which facts any candidate has", () => {
    const have = coverage([candidate(), candidate({ experienceYears: 4 })]);
    assert.deepEqual(have, { total: 2, experience: 1, workAuthorization: 0, location: 2 });
  });
});
