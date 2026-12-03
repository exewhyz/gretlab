import assert from "node:assert/strict"
import { test } from "node:test"

import {
  readClearedList,
  placementNext,
  cutoff,
  driveEligibility,
  lakh,
  placementFigures,
  readPlacementSettings,
} from "./placement.ts"

const drive = {
  groupIds: ["cse"],
  passingYear: 2027,
  minCgpa: 7,
  maxBacklogs: 0,
  ctc: 12,
}
const student = {
  groupIds: ["cse", "cse-a"],
  passingYear: 2027,
  cgpa: 8.2,
  backlogs: 0,
  optedOut: false,
  bestOfferCtc: null,
}
const policy = { mode: "one" as const, dreamMultiple: 1.5 }

test("a student who meets every bar is eligible", () => {
  assert.deepEqual(driveEligibility(drive, student, policy), {
    eligible: true,
    reasons: [],
  })
})

test("each bar missed gives its own reason", () => {
  const r = driveEligibility(
    drive,
    {
      ...student,
      groupIds: ["mech"],
      passingYear: 2028,
      cgpa: 6.5,
      backlogs: 2,
    },
    policy
  )
  assert.equal(r.eligible, false)
  assert.deepEqual(r.reasons, [
    "Not for your class.",
    "For the class of 2027.",
    "Needs a CGPA of 7.0 (yours: 6.50).",
    "At most 0 backlogs (you have 2).",
  ])
  assert.deepEqual(
    driveEligibility(drive, { ...student, cgpa: null }, policy).reasons,
    ["Needs a CGPA of 7.0; you have none on record yet."]
  )
  assert.deepEqual(
    driveEligibility(drive, { ...student, optedOut: true }, policy).reasons,
    ["You've opted out of placements."]
  )
})

test("a drive with no bars is open to everyone", () => {
  const open = {
    groupIds: [],
    passingYear: null,
    minCgpa: null,
    maxBacklogs: null,
    ctc: 5,
  }
  assert.equal(
    driveEligibility(
      open,
      { ...student, groupIds: ["mech"], cgpa: null, backlogs: 3 },
      policy
    ).eligible,
    true
  )
})

test("once placed, only a dream drive (1.5× the best offer) is allowed, unless offers are unlimited", () => {
  const placed = { ...student, bestOfferCtc: 8 }
  assert.deepEqual(driveEligibility({ ...drive, ctc: 11 }, placed, policy).reasons, [
    "You're placed: only drives of ₹12.0 LPA or more (1.5× your best offer).",
  ])
  assert.equal(
    driveEligibility({ ...drive, ctc: 12 }, placed, policy).eligible,
    true
  )
  assert.equal(
    driveEligibility({ ...drive, ctc: 9 }, placed, {
      mode: "unlimited",
      dreamMultiple: 1.5,
    }).eligible,
    true
  )
})

test("an application moves forward, and only while it's still in", () => {
  assert.deepEqual(
    placementNext("in_process", "advance", { round: 0, rounds: 3 }),
    { ok: true, status: "in_process", round: 1 }
  )
  assert.deepEqual(
    placementNext("in_process", "advance", { round: 2, rounds: 3 }),
    { ok: true, status: "selected", round: 2 }
  )
  assert.deepEqual(
    placementNext("in_process", "reject", { round: 1, rounds: 3 }),
    { ok: true, status: "not_selected", round: 1 }
  )
  assert.deepEqual(
    placementNext("in_process", "withdraw", { round: 0, rounds: 3 }),
    { ok: true, status: "withdrawn", round: 0 }
  )
  assert.deepEqual(
    placementNext("selected", "offer", { round: 2, rounds: 3 }),
    { ok: true, status: "offered", round: 2 }
  )
  assert.deepEqual(
    placementNext("offered", "accept", { round: 2, rounds: 3 }),
    { ok: true, status: "accepted", round: 2 }
  )
  assert.deepEqual(
    placementNext("offered", "decline", { round: 2, rounds: 3 }),
    { ok: true, status: "declined", round: 2 }
  )
  assert.equal(
    placementNext("not_selected", "advance", { round: 1, rounds: 3 }).ok,
    false
  )
  assert.equal(
    placementNext("selected", "withdraw", { round: 2, rounds: 3 }).ok,
    false
  )
  assert.equal(
    placementNext("accepted", "decline", { round: 2, rounds: 3 }).ok,
    false
  )
  assert.equal(
    placementNext("in_process", "offer", { round: 0, rounds: 3 }).ok,
    false
  )
  // A drive with no rounds selects on advance.
  assert.deepEqual(
    placementNext("in_process", "advance", { round: 0, rounds: 0 }),
    { ok: true, status: "selected", round: 0 }
  )
})

test("a cut-off by score, by the top N with ties kept, or both; no score never advances", () => {
  const scores = [
    { id: "a", score: 300 },
    { id: "b", score: 250 },
    { id: "c", score: 250 },
    { id: "d", score: 100 },
    { id: "e", score: null },
  ]
  assert.deepEqual([...cutoff(scores, { minScore: 200, top: null })].sort(), [
    "a",
    "b",
    "c",
  ])
  assert.deepEqual([...cutoff(scores, { minScore: null, top: 2 })].sort(), [
    "a",
    "b",
    "c",
  ])
  assert.deepEqual([...cutoff(scores, { minScore: 260, top: 2 })].sort(), ["a"])
  assert.deepEqual([...cutoff(scores, { minScore: null, top: null })].sort(), [
    "a",
    "b",
    "c",
    "d",
  ])
  assert.deepEqual([...cutoff(scores, { minScore: null, top: 0 })], [])
})

test("the placement record: placed share, highest, median and average", () => {
  const f = placementFigures([
    { eligible: true, offers: [12, 6] },
    { eligible: true, offers: [8] },
    { eligible: true, offers: [] },
    { eligible: false, offers: [] },
  ])
  assert.deepEqual(f, {
    eligible: 3,
    placed: 2,
    placedPercent: 66.7,
    offers: 3,
    highest: 12,
    median: 10,
    average: 10,
  })
  assert.deepEqual(placementFigures([]), {
    eligible: 0,
    placed: 0,
    placedPercent: null,
    offers: 0,
    highest: null,
    median: null,
    average: null,
  })
})

test("settings read with defaults, and packages in lakh", () => {
  assert.deepEqual(readPlacementSettings(null), {
    mode: "one",
    dreamMultiple: 1.5,
  })
  assert.deepEqual(
    readPlacementSettings({
      placement: { mode: "unlimited", dreamMultiple: 2 },
    }),
    { mode: "unlimited", dreamMultiple: 2 }
  )
  assert.deepEqual(
    readPlacementSettings({ placement: { mode: "x", dreamMultiple: -1 } }),
    { mode: "one", dreamMultiple: 1.5 }
  )
  assert.equal(lakh(12), "₹12.0 LPA")
  assert.equal(lakh(4.25), "₹4.25 LPA")
})

test("a pasted list of who cleared a round: admission numbers or emails, one or more a line", () => {
  assert.deepEqual(
    readClearedList("Admission no\nADM001, adm002\n\n  priya@college.edu\nADM001"),
    { keys: ["adm001", "adm002", "priya@college.edu"], header: true }
  )
  assert.deepEqual(readClearedList(""), { keys: [], header: false })
  // A spreadsheet's column with its quotes and tabs.
  assert.deepEqual(readClearedList('"ADM9"\t\r\n"ADM10"'), { keys: ["adm9", "adm10"], header: false })
})
