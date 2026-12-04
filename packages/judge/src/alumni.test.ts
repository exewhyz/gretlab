import assert from "node:assert/strict"
import { test } from "node:test"

import {
  alumniFigures,
  inTouch,
  passingYearOf,
  postOpen,
  readAlumniLine,
  seenAs,
  type Alumnus,
} from "./alumni.ts"

const NOW = new Date("2026-12-04T10:00:00Z")
const someone: Alumnus = {
  userId: "u1",
  name: "Asha Rao",
  email: "asha@example.com",
  phone: "+919800000000",
  passingYear: 2022,
  branch: "CSE",
  company: "Infosys",
  role: "Engineer",
  city: "Bengaluru",
  higherStudies: "",
  linkedin: "https://www.linkedin.com/in/asha",
  note: "Happy to mentor",
  listed: true,
  contactable: false,
  updatedAt: new Date("2026-06-01T00:00:00Z"),
}

test("in touch: the profile was updated within a year", () => {
  assert.equal(inTouch(new Date("2025-12-05T00:00:00Z"), NOW), true)
  assert.equal(inTouch(new Date("2025-12-03T00:00:00Z"), NOW), false)
  assert.equal(inTouch(null, NOW), false)
})

test("the passing year is the calendar year the academic year ends in", () => {
  assert.equal(passingYearOf("2026-05-31"), 2026)
  assert.equal(passingYearOf("2027-03-31"), 2027)
})

test("a listed alumnus shows to members without contact details unless contactable", () => {
  const seen = seenAs(someone, "member")
  assert.ok(seen)
  assert.equal(seen.company, "Infosys")
  assert.equal(seen.email, null)
  assert.equal(seen.phone, null)
  const contactable = seenAs({ ...someone, contactable: true }, "member")
  assert.equal(contactable?.email, "asha@example.com")
  assert.equal(contactable?.phone, "+919800000000")
})

test("an unlisted alumnus is hidden from members, never from the office or themselves", () => {
  const hidden = { ...someone, listed: false, contactable: true }
  assert.equal(seenAs(hidden, "member"), null)
  assert.equal(seenAs(hidden, "office")?.email, "asha@example.com")
  assert.equal(seenAs(hidden, "self")?.email, "asha@example.com")
  // Contactable without listed means nothing to members.
  assert.equal(seenAs({ ...hidden, contactable: true }, "member"), null)
})

test("the office sees contact details even when not contactable", () => {
  assert.equal(seenAs(someone, "office")?.phone, "+919800000000")
})

test("a job is open until the end of its closing day; notices always; events until they end", () => {
  assert.equal(
    postOpen({ kind: "job", closesOn: "2026-12-04", endsAt: null }, NOW),
    true
  )
  assert.equal(
    postOpen({ kind: "job", closesOn: "2026-12-03", endsAt: null }, NOW),
    false
  )
  assert.equal(
    postOpen({ kind: "job", closesOn: null, endsAt: null }, NOW),
    true
  )
  assert.equal(
    postOpen({ kind: "notice", closesOn: null, endsAt: null }, NOW),
    true
  )
  assert.equal(
    postOpen(
      {
        kind: "event",
        closesOn: null,
        endsAt: new Date("2026-12-04T09:00:00Z"),
      },
      NOW
    ),
    false
  )
  assert.equal(
    postOpen(
      {
        kind: "event",
        closesOn: null,
        endsAt: new Date("2026-12-05T09:00:00Z"),
      },
      NOW
    ),
    true
  )
})

test("a list line: email, name, passing year, branch", () => {
  assert.deepEqual(
    readAlumniLine("Asha@Example.com, Asha Rao, 2019, CSE", 2026),
    {
      ok: true,
      value: {
        email: "asha@example.com",
        name: "Asha Rao",
        passingYear: 2019,
        branch: "CSE",
      },
    }
  )
  assert.deepEqual(readAlumniLine("ravi@example.com\tRavi\t2020", 2026), {
    ok: true,
    value: {
      email: "ravi@example.com",
      name: "Ravi",
      passingYear: 2020,
      branch: "",
    },
  })
  assert.equal(readAlumniLine("not-an-email, X, 2019", 2026).ok, false)
  assert.equal(readAlumniLine("a@b.co, X, 1899", 2026).ok, false)
  assert.equal(readAlumniLine("a@b.co, X, 2028", 2026).ok, false)
  assert.equal(readAlumniLine("a@b.co, X, twenty", 2026).ok, false)
  assert.equal(readAlumniLine("a@b.co", 2026).ok, false)
})

test("figures: by batch newest first, in touch, listed, companies merged by case, higher studies", () => {
  const f = alumniFigures(
    [
      { ...someone },
      {
        ...someone,
        userId: "u2",
        company: " infosys ",
        listed: false,
        updatedAt: null,
        passingYear: 2021,
      },
      { ...someone, userId: "u3", company: "TCS", passingYear: 2022 },
      {
        ...someone,
        userId: "u4",
        company: "",
        higherStudies: "IIT Bombay, MTech",
        passingYear: null,
      },
    ],
    NOW
  )
  assert.equal(f.total, 4)
  assert.equal(f.inTouch, 3)
  assert.equal(f.listed, 3)
  assert.equal(f.higherStudies, 1)
  assert.deepEqual(f.byBatch, [
    { year: 2022, count: 2 },
    { year: 2021, count: 1 },
    { year: null, count: 1 },
  ])
  assert.deepEqual(f.companies, [
    { company: "Infosys", count: 2 },
    { company: "TCS", count: 1 },
  ])
})
