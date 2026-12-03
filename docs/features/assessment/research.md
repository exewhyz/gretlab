---
title: Research records
description: Faculty's publications, patents, funded projects, consultancy and PhD scholars, looked up by DOI and verified by a research cell, feeding NIRF's research score and NAAC's criterion 3.
glance:
  who:
    - role: Teacher
      note: adds and keeps their own research records
    - role: Research coordinator
      note: verifies or returns records, refreshes citations, downloads the list
  where:
    path: /orgs/<slug>/manage/research
    menu: "Academics › Research, Academics › My research"
  permissions: [research.manage, research.verify, research.view]
  module: research
---

Research is 30% of an NIRF ranking and the whole of NAAC's criterion 3, yet most colleges keep
it in spreadsheets the IQAC chases every year. Here each teacher keeps their own records, a
research cell checks them, and the verified ones count in the
[NIRF and NAAC data](/features/assessment/accreditation/) on their own.

It's off until switched on in Settings › Modules. A college's suggested roles include **Research
coordinator**.

## A teacher's records

Under **Academics › My research**, anyone who teaches adds:

- **Journal articles, conference papers, books and chapters.** Type the DOI and press **Look it
  up**: the title, venue, year, ISSN or ISBN and authors fill in from OpenAlex, or Crossref when
  OpenAlex doesn't know it. Mark where it's indexed (Scopus, Web of Science, UGC CARE).
- **Patents:** the number, filed, published or granted, and the dates.
- **Funded projects:** the agency and its type, your role (PI or co-PI), the amount sanctioned,
  the dates, and the money **received in each financial year**.
- **Consultancy:** the client and the money received in each financial year.
- **PhD scholars** you guide: registered or awarded, and the dates.

Add colleagues as co-authors, co-inventors or co-investigators: the record shows in their list
too and counts once. A DOI can be recorded only once in the college, so ask whoever added it to
add you. An evidence link (the DOI page, a sanction letter in a drive) helps the research cell.

Each record waits to be verified. If it's returned, the note says what to fix; save it to send
it back. Changing a verified record sends it back to be verified again.

## The research cell

**Academics › Research** lists every record, those waiting first, filtered by status, kind and
year and searched by title, DOI or author. **Verify** it, or **Return** it with a note; everyone
on the record is told. The research cell can correct any record without changing its status.
**Download CSV** gives the filtered list.

**Refresh citations** reads every DOI's current citation count; GretLab also does it once a week
for counts more than a month old. Only the DOI is sent to OpenAlex and Crossref: never anyone's
name, email or anything else of the college's.

## In the NIRF and NAAC figures

Only verified records count, each once:

- **NIRF, research and professional practice** (the three years before the academic year):
  publications and per faculty member, their citations, patents published and granted, and
  research funding and consultancy received, with a yearly figure per faculty member.
- **NAAC, criterion 3** (five years): papers in UGC CARE journals per teacher; books, chapters
  and proceedings per teacher; funded projects per teacher and grants received; PhD scholars
  registered per guide; consultancy received.

Publications count by the year on them; patents, projects and scholars by their dates; money by
the financial year it was received in (April to March).

## Through the API

Under `/api/v1/orgs/<slug>/research`: `mine` (a teacher's records; POST adds one),
`records/<id>` (PUT, DELETE), `records/<id>/review` (POST, the research cell), `lookup?doi=`,
the research cell's list (`?status=&kind=&year=&q=&page=`, `&format=csv`), and `citations`
(POST, starts a refresh).
