import assert from "node:assert/strict"
import { test } from "node:test"

import {
  CATEGORIES,
  INDIAN_STATES,
  OUTSIDE_INDIA,
  readAccreditationSettings,
  demandRatio,
  inStipulatedTime,
  median,
  readCategory,
  readHomeState,
  share,
  studentsPerFaculty,
} from "./accreditation.ts"

test("categories read from an import cell, in any case or spelling", () => {
  assert.deepEqual(readCategory("OBC"), { value: "obc" })
  assert.deepEqual(readCategory(" sc "), { value: "sc" })
  assert.deepEqual(readCategory("General"), { value: "general" })
  assert.deepEqual(readCategory("GEN"), { value: "general" })
  assert.deepEqual(readCategory("open"), { value: "general" })
  assert.deepEqual(readCategory("EWS"), { value: "ews" })
  assert.deepEqual(readCategory(""), { value: "" })
  assert.equal(
    readCategory("rich").problem,
    "Category: one of General, EWS, OBC, SC or ST"
  )
  assert.deepEqual(CATEGORIES, ["general", "ews", "obc", "sc", "st"])
})

test("home states: every state and union territory, or outside India", () => {
  assert.equal(INDIAN_STATES.length, 36)
  assert.deepEqual(readHomeState("karnataka"), { value: "Karnataka" })
  assert.deepEqual(readHomeState("Tamil  Nadu"), { value: "Tamil Nadu" })
  assert.deepEqual(readHomeState("Outside India"), { value: OUTSIDE_INDIA })
  assert.deepEqual(readHomeState("abroad"), { value: OUTSIDE_INDIA })
  assert.deepEqual(readHomeState(""), { value: "" })
  assert.equal(
    readHomeState("Atlantis").problem,
    "Home state: an Indian state or union territory, or Outside India"
  )
})

test("shares to one place, none of nothing", () => {
  assert.equal(share(1, 3), 33.3)
  assert.equal(share(2, 3), 66.7)
  assert.equal(share(5, 5), 100)
  assert.equal(share(0, 0), null)
})

test("students per full-time teacher, to one place", () => {
  assert.equal(studentsPerFaculty(240, 12), 20)
  assert.equal(studentsPerFaculty(250, 12), 20.8)
  assert.equal(studentsPerFaculty(10, 0), null)
})

test("graduating in the stipulated time: by the program's length, with half a year's grace", () => {
  // A four-year program from July 2022: graduated by the end of 2026's summer is in time.
  assert.equal(inStipulatedTime("2022-07-15", "2026-05-31", 4), true)
  assert.equal(inStipulatedTime("2022-07-15", "2027-01-10", 4), true)
  assert.equal(inStipulatedTime("2022-07-15", "2027-03-01", 4), false)
  assert.equal(inStipulatedTime("2022-07-15", null, 4), false)
  assert.equal(inStipulatedTime("2024-07-01", "2026-06-30", 2), true)
})

test("the median, and demand per seat", () => {
  assert.equal(median([]), null)
  assert.equal(median([7]), 7)
  assert.equal(median([12, 6, 8]), 8)
  assert.equal(median([6, 8, 10, 12]), 9)
  assert.equal(demandRatio(450, 120), 3.8)
  assert.equal(demandRatio(10, 0), null)
})

test("the institution's own state, from its settings", () => {
  assert.deepEqual(readAccreditationSettings(null), { state: "" })
  assert.deepEqual(
    readAccreditationSettings({ accreditation: { state: "Kerala" } }),
    { state: "Kerala" }
  )
  assert.deepEqual(
    readAccreditationSettings({ accreditation: { state: "Atlantis" } }),
    { state: "" }
  )
})
