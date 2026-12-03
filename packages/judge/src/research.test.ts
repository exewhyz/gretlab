import assert from "node:assert/strict"
import { test } from "node:test"

import {
  financialYearOf,
  fromCrossref,
  fromOpenAlex,
  normalizeDoi,
  previousFinancialYears,
  receivedIn,
  RESEARCH_KINDS,
} from "./research.ts"

test("a DOI however it's pasted: the bare, lower-case 10.x/y form", () => {
  assert.equal(
    normalizeDoi("10.1145/3368089.3409758"),
    "10.1145/3368089.3409758"
  )
  assert.equal(
    normalizeDoi("https://doi.org/10.1016/J.JSS.2021.111044"),
    "10.1016/j.jss.2021.111044"
  )
  assert.equal(
    normalizeDoi("  doi:10.1109/ICSE.2019.00012 "),
    "10.1109/icse.2019.00012"
  )
  assert.equal(normalizeDoi("http://dx.doi.org/10.5555/abc"), "10.5555/abc")
  assert.equal(normalizeDoi("not a doi"), null)
  assert.equal(normalizeDoi("10.12/x"), null)
  assert.equal(normalizeDoi(""), null)
})

test("financial years run April to March", () => {
  assert.equal(financialYearOf("2025-04-01"), "2025-26")
  assert.equal(financialYearOf("2026-03-31"), "2025-26")
  assert.equal(financialYearOf("2026-12-03"), "2026-27")
  assert.equal(financialYearOf("2000-01-15"), "1999-00")
})

test("the previous completed financial years, oldest first", () => {
  assert.deepEqual(previousFinancialYears("2026-12-03", 3), [
    "2023-24",
    "2024-25",
    "2025-26",
  ])
  assert.deepEqual(previousFinancialYears("2026-02-10", 2), [
    "2023-24",
    "2024-25",
  ])
})

test("money received in some financial years", () => {
  const received = { "2023-24": 500000, "2024-25": 250000, "2019-20": 1000000 }
  assert.equal(receivedIn(received, ["2023-24", "2024-25", "2025-26"]), 750000)
  assert.equal(receivedIn({}, ["2023-24"]), 0)
  assert.equal(
    receivedIn({ "2023-24": -5 } as Record<string, number>, ["2023-24"]),
    0
  )
})

test("the kinds of record", () => {
  assert.deepEqual(RESEARCH_KINDS, [
    "journal",
    "conference",
    "book",
    "chapter",
    "patent",
    "project",
    "consultancy",
    "phd",
  ])
})

// Trimmed from a real OpenAlex answer (api.openalex.org/works/doi:…).
const openAlexWork = {
  id: "https://openalex.org/W3091290547",
  doi: "https://doi.org/10.1145/3368089.3409758",
  title: "Deep learning for code review",
  display_name: "Deep learning for code review",
  publication_year: 2020,
  type: "article",
  type_crossref: "proceedings-article",
  primary_location: {
    source: {
      display_name: "Proceedings of ESEC/FSE 2020",
      issn_l: null,
      issn: null,
      type: "conference",
    },
  },
  authorships: [
    { author: { display_name: "Asha Rao" } },
    { author: { display_name: "Vikram Iyer" } },
  ],
  cited_by_count: 42,
}

test("an OpenAlex work becomes a record's fields", () => {
  assert.deepEqual(fromOpenAlex(openAlexWork), {
    doi: "10.1145/3368089.3409758",
    title: "Deep learning for code review",
    year: 2020,
    kind: "conference",
    venue: "Proceedings of ESEC/FSE 2020",
    issn: "",
    isbn: "",
    authors: ["Asha Rao", "Vikram Iyer"],
    citations: 42,
  })
  const journal = fromOpenAlex({
    ...openAlexWork,
    type_crossref: "journal-article",
    primary_location: {
      source: {
        display_name: "Journal of Systems and Software",
        issn_l: "0164-1212",
        issn: ["0164-1212"],
        type: "journal",
      },
    },
  })
  assert.equal(journal?.kind, "journal")
  assert.equal(journal?.issn, "0164-1212")
  assert.equal(fromOpenAlex({}), null)
})

// Trimmed from a real Crossref answer (api.crossref.org/works/…), its `message`.
const crossrefMessage = {
  DOI: "10.1007/978-3-030-58452-8_12",
  type: "book-chapter",
  title: ["Teaching programming at scale"],
  "container-title": ["Lecture Notes in Computer Science"],
  ISBN: ["9783030584511", "9783030584528"],
  ISSN: ["0302-9743"],
  issued: { "date-parts": [[2020, 9, 1]] },
  author: [{ given: "Asha", family: "Rao" }, { name: "GretLab Consortium" }],
  "is-referenced-by-count": 7,
}

test("a Crossref work becomes a record's fields", () => {
  assert.deepEqual(fromCrossref(crossrefMessage), {
    doi: "10.1007/978-3-030-58452-8_12",
    title: "Teaching programming at scale",
    year: 2020,
    kind: "chapter",
    venue: "Lecture Notes in Computer Science",
    issn: "0302-9743",
    isbn: "9783030584511",
    authors: ["Asha Rao", "GretLab Consortium"],
    citations: 7,
  })
  assert.equal(
    fromCrossref({ ...crossrefMessage, type: "journal-article" })?.kind,
    "journal"
  )
  assert.equal(
    fromCrossref({ ...crossrefMessage, type: "proceedings-article" })?.kind,
    "conference"
  )
  assert.equal(
    fromCrossref({ ...crossrefMessage, type: "monograph" })?.kind,
    "book"
  )
  assert.equal(fromCrossref({}), null)
})
