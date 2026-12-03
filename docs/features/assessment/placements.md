---
title: Placement cell
description: Companies and their campus drives, eligibility by class, CGPA and backlogs, students applying, a coding round judged in GretLab, interviews from a list, offers, exports for recruiters and the placement record.
glance:
  who:
    - role: Placement officer
      note: runs companies, drives, rounds and offers; downloads exports and the record
    - role: Student
      note: keeps a placement profile, sees open drives and why they're eligible or not, applies, takes the coding round, accepts or declines offers
  where:
    path: /orgs/<slug>/manage/placements
    menu: "Academics › Placements"
  permissions: [placement.manage, placement.drives, placement.view]
  module: placement
---

The placement cell for colleges and universities: companies come for **drives**, eligible
students apply, rounds shortlist them (a coding test judged in GretLab, then interviews), and the
last round's selected get **offers**. Only the placement office uses it; recruiters don't sign
in, they get spreadsheets from the office.

It's off until switched on in Settings › Modules. A college's suggested roles include
**Placement officer** (runs placements and contests, and reads student records).

## Companies and drives

Under **Manage › Placements**:

- **Companies:** the name, website, sector, the recruiter's contact (only the office sees it) and
  notes. A company with drives can't be deleted.
- **Drives:** the company, a title and role, full time or internship, the package (CTC in lakh a
  year; a stipend a month for an internship), location, a description, when applications open
  and close, and who may apply:
  - the classes it's for (a department covers its batches; none ticked means every class);
  - the passing-out year;
  - the minimum CGPA and the most backlogs allowed.
- **Rounds**, in order: a **coding contest** in GretLab, with a cut-off score or a number to take
  from the top, or a round **marked here** (aptitude, group discussion, interview).

A drive starts as a draft. **Open applications** opens it; the first time it opens, every
eligible student is told (by notification and email, and by SMS or WhatsApp where switched on).
Close it when applications end, and mark it completed when it's done.

## Students

Each student's **standing** is filled in for them:

- **CGPA and backlogs** from published results only: an affiliated college's university results,
  otherwise your own grade cards. When neither has one (a lateral entry, results kept elsewhere),
  the office can set a CGPA by hand under **Students**.
- **Passing-out year**, which the office sets for a whole class at once under **Students** (or
  one student at a time).
- **Coding record**: problems solved in the coding lab and their contest rating.

Students open **Placements** in their sidebar. They keep a profile (a résumé link, skills, a note
for recruiters, or opting out of placements), and see the open drives for their class, each
marked eligible or not with the reasons ("Needs a CGPA of 7.0 (yours: 6.50)", "For the class of
2027"). They apply while the window is open, once per drive, and may withdraw while in process.

**Offer policy** (the Offer policy tab): **one offer, then dream drives** (the default: once
placed, a student may only apply to drives paying at least 1.5 times their best offer; the
multiple can be changed) or **unlimited**. An internship's offer doesn't count toward it.

## Rounds

A drive's page opens on its **Applicants**: a card for each round with how many are at it, and
the applicants with each round's result.

- **A coding round:** press **Make the contest** for a draft contest tied to the round, then add
  problems and publish it from the contest editor. Only applicants at that round can open it;
  anyone else in the college sees nothing. Once it has ended, **Apply cut-off**: those at or above
  the minimum score (and/or within the top number, ties with the last place taken all included)
  move on, the rest aren't shortlisted, and everyone keeps their score. The contest's board,
  plagiarism check and code replay work as for any contest.
- **A round marked here:** tick applicants and **Move on** or **Turn down**, or **Who cleared
  it**: paste or upload the company's list of admission numbers or emails. A list naming anyone
  who isn't at that round is refused whole, with the names, and nothing changes.
- **Offers:** after the last round, tick the selected and **Make offers** (the drive's package
  unless you enter another). The student accepts or declines on their page, or the office records
  their answer.

Students are told at every step: through to the next round, not shortlisted, selected, offered.

## For recruiters

**Download for the recruiter** on a drive's applicants gives a spreadsheet of everyone, one
round's applicants, or a status (selected, offers): name, email, admission and university
registration numbers, class, passing-out year, CGPA, backlogs, résumé, skills, the student's note,
problems solved, contest rating, each round's result and the offer. **Phone numbers are left out
unless you tick them.** It's made in the background, so drives of any size download, and every
download is recorded in the activity log.

## The placement record

The **Record** tab shows a passing-out year by branch (the department a student sits under):
students eligible (not opted out), placed (a full-time offer standing), offers, and the highest,
median and average of each placed student's best package, with internships counted apart; then
each company's offers and acceptances. Download it as CSV for NAAC, NIRF or your annual report.

## Through the API

Everything above is under `/api/v1/orgs/<slug>/placements`, for an API key carrying the
placement permissions: `drives`, `drives/<id>/applicants`, `drives/<id>/export` (`GET` answers the
CSV at once; `?round=`, `?status=`, `?phone=1`) and `record?year=&format=csv`.
