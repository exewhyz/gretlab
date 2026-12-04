---
title: NIRF and NAAC data
description: GretLab's own figures laid out as NIRF's tables and NAAC's quantitative metrics for a year (student strength, graduation outcomes, faculty, results, attendance, outcomes, satisfaction), with what's missing, CSVs and a PDF pack.
glance:
  who:
    - role: IQAC coordinator
      note: marks programs and intakes, reads the tables, downloads the pack
  where:
    path: /orgs/<slug>/manage/accreditation
    menu: "Academics › NIRF and NAAC"
  permissions: [accreditation.manage, accreditation.view, accreditation.programs]
  module: accreditation
---

Every year a college or university assembles the same numbers for **NIRF** (the national
ranking) and **NAAC** (accreditation). Most of them are already in GretLab: who's enrolled,
their results, attendance, placements, outcomes, feedback. This lays them out the way the two
ask, for any academic year, so the IQAC starts from figures instead of spreadsheets.

It's GretLab's own data in NIRF's and NAAC's long-standing table shapes, not the official
forms. NAAC's newer binary and graded framework hasn't published its metrics in full, and NIRF's
form changes from year to year, so every figure says how it's counted. Check them against your
records before filing.

It's off until switched on in Settings › Modules. A college's suggested roles include **IQAC
coordinator**.

## Setting up

Under **Manage › NIRF and NAAC › Programs**:

- **Programs:** mark the classes NIRF and NAAC count as programs (usually each department, or
  each program in a university), with the level (undergraduate, postgraduate, diploma, PhD) and
  how many years it takes. A program can't sit inside another, so nobody counts twice.
- **Sanctioned intake** for each program and academic year.
- **Your institution's state**, so students from it count as "within the state".

And a few details GretLab didn't keep before:

- **On each student's record:** their category (General, EWS, OBC, SC or ST) and home state (an
  Indian state or union territory, or outside India). Both are optional columns in the student
  import too. Only staff who may see student records see them; students don't see them on their
  own profile, and the activity log records that they changed, never what to.
- **On each staff member's details:** their highest qualification, years of experience before
  joining, and whether they're regular or on contract.
- **On a student's placement profile:** whether they're going on to higher studies (or
  self-employed); the placement office can record it too.

## NIRF

For the year you choose:

1. **Sanctioned and total student strength** by program: the sanctioned intake, students, male
   and female, from within the state, other states and outside India, SC, ST and OBC together,
   EWS.
2. **Graduation outcomes** for the batch due to graduate at the end of the year (for a four-year
   program, those admitted three years before it began): how many graduated within the
   stipulated time, how many were placed, the median package of the placed, and how many went on
   to higher studies. The median is of the CTC offered; NIRF asks for salaries actually paid, so
   check it before filing.
3. **Faculty:** members holding a teaching role, the share with a PhD, regular and contract,
   average experience, and students per faculty member.
4. **Results:** of the students who sat the year's published exams (your own, and your
   university's when you're affiliated), how many passed everything.

**What's missing** lists what the tables can't count yet (students without a category or home
state, programs without an intake, teachers without a qualification), with links to fix it.

## NAAC

Twelve metrics for the same year, each with the number it had in NAAC's 2017 manual: enrolment
against sanctioned seats, applications per seat (from Admissions), the share admitted to
reserved categories, students per full-time teacher, full-time teachers with a PhD, average
teaching experience, pass percentage, average attendance, placement and progression of the
outgoing batch, course outcomes reaching level 2 or more, and student satisfaction from feedback
rounds. Then each program outcome's attainment, averaged over the classes that map their course
outcomes to it.

With [Research records](/features/assessment/research/) on, criterion 3's research metrics are
added; with [Alumni](/features/people/alumni/) on, criterion 5.4's: the share of alumni in touch,
alumni events held in the year, and jobs and internships alumni posted.

Course outcomes are read from each class's Outcomes report with your own access: a class whose
grades you may not see is left out, and the page says how many were.

## Downloads

Each NIRF table and the NAAC metrics download as CSV. **Download the pack (PDF)** makes the
whole year (what's missing, the NIRF tables, the NAAC metrics) as one document on your
letterhead, in the background. Every pack is recorded in the activity log.

## Through the API

Under `/api/v1/orgs/<slug>/accreditation`: `programs`, `nirf?year=` (add `&format=csv&table=`
for one table), `naac?year=` (`&format=csv`), and `pack` (POST, starts the PDF).
