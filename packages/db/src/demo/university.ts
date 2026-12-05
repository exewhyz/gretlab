import { and, eq, inArray } from "drizzle-orm"

import { registrationNumber } from "@workspace/judge"

import {
  classPrograms,
  orgAffiliations,
  subjects,
  syllabusCourses,
  universityExams,
  universityMarks,
  universityRegCounters,
  universityRegistrations,
} from "../index.ts"
import type { College } from "./college.ts"
import { at, chance, day, db, emailFor, give, group, insertAll, int, join, makeOrg, makeUsers, normal, person, remember } from "./shared.ts"

/*
 * A university with Northfield as its affiliated college: the common syllabus for B.Tech
 * Computer Science, Northfield's second-year batch mapped to its third semester and
 * registered with the university, last semester's university exam published with results,
 * and this semester's open for marks.
 */

export const UNIVERSITY_SLUG = "deccan-university"
const LABEL = "Deccan Technological University (university)"
const CODE = "NIT"

const SEMESTER_2 = [
  { name: "Programming in C", code: "CS102", credits: 4 },
  { name: "Engineering Mathematics II", code: "MA102", credits: 4 },
  { name: "Digital Logic Design", code: "CS103", credits: 3 },
]
const SEMESTER_3 = [
  { name: "Data Structures", code: "CS201", credits: 4 },
  { name: "Database Management Systems", code: "CS202", credits: 4 },
  { name: "Discrete Mathematics", code: "MA201", credits: 3 },
  { name: "Data Structures Lab", code: "CS291", credits: 1.5 },
]

export async function buildUniversity(c: College) {
  const mk = (name: string, local: string) => ({ name, email: emailFor(local, UNIVERSITY_SLUG) })
  const [owner, registrar, controller, affiliation] = await makeUsers([
    mk("Prof. Rajendra Deshpande", "owner"),
    mk(person().name, "registrar"),
    mk(person().name, "exams"),
    mk(person().name, "affiliation"),
  ])
  const org = await makeOrg({
    slug: UNIVERSITY_SLUG,
    name: "Deccan Technological University",
    type: "university",
    description: "A technological university with engineering colleges affiliated across the state.",
    modules: { affiliation: true, records: true, exams: true, subjects: true },
    owner: owner!,
  })
  await join(org, [registrar!, controller!, affiliation!])
  await give(org, registrar!, "registrar")
  await give(org, controller!, "controller_of_exams")
  await give(org, affiliation!, "affiliation_office")
  remember(LABEL, "Owner", owner!)
  remember(LABEL, "Registrar (registrations)", registrar!)
  remember(LABEL, "Controller of examinations", controller!)
  remember(LABEL, "Affiliation office", affiliation!)

  const school = await group(org, "School of Engineering")
  const dept = await group(org, "Department of Computer Science", school)
  const program = await group(org, "B.Tech Computer Science and Engineering", dept)

  const made = await db
    .insert(subjects)
    .values([...SEMESTER_2, ...SEMESTER_3].map((s) => ({ orgId: org.id, name: s.name, code: s.code, credits: s.credits })))
    .returning({ id: subjects.id, code: subjects.code })
  const subjectOf = (code: string) => made.find((s) => s.code === code)!.id
  await insertAll(syllabusCourses, [
    ...SEMESTER_2.map((s, i) => ({ universityId: org.id, programId: program, semester: 2, subjectId: subjectOf(s.code), internalMax: 40, externalMax: 60, passExternal: 24, passTotal: 40, position: i })),
    ...SEMESTER_3.map((s, i) => ({ universityId: org.id, programId: program, semester: 3, subjectId: subjectOf(s.code), internalMax: s.code === "CS291" ? 50 : 40, externalMax: s.code === "CS291" ? 50 : 60, passExternal: s.code === "CS291" ? 20 : 24, passTotal: 40, position: i })),
  ])

  // Northfield, affiliated; its CSE second-year batch takes the third semester.
  await db.insert(orgAffiliations).values({ universityId: org.id, collegeId: c.org.id, status: "active", collegeCode: CODE, note: "Affiliated for B.Tech CSE and ECE.", requestedBy: c.owner.id, decidedBy: affiliation!.id, requestedAt: at(-190), decidedAt: at(-185) })
  const cse2 = c.batches.find((b) => b.name === "CSE 2nd year")!
  await db.insert(classPrograms).values({ orgId: c.org.id, groupId: cse2.id, universityId: org.id, programId: program, semester: 3, createdBy: c.hodCse.id, createdAt: at(-150) })
  // The college's own copies of the third semester's courses, linked to the university's.
  const copies = await db.select({ id: subjects.id, code: subjects.code }).from(subjects).where(and(eq(subjects.orgId, c.org.id), inArray(subjects.code, SEMESTER_3.map((s) => s.code))))
  for (const copy of copies) await db.update(subjects).set({ sourceSubjectId: subjectOf(copy.code!) }).where(eq(subjects.id, copy.id))

  // Registration: the batch approved with university numbers; two still waiting.
  const kids = c.students.filter((s) => s.batch === cse2.id)
  const admissionYear = c.ay.start - 1
  const approved = kids.slice(0, kids.length - 2)
  await insertAll(universityRegistrations, [
    ...approved.map((s, i) => ({ universityId: org.id, collegeId: c.org.id, studentId: s.id, programId: program, admissionYear, status: "approved", regNo: registrationNumber(CODE, admissionYear, i + 1), requestedBy: c.hodCse.id, decidedBy: registrar!.id, requestedAt: at(-140), decidedAt: at(-132) })),
    ...kids.slice(-2).map((s) => ({ universityId: org.id, collegeId: c.org.id, studentId: s.id, programId: program, admissionYear, status: "requested", requestedBy: c.hodCse.id, requestedAt: at(-4) })),
  ])
  await db.insert(universityRegCounters).values({ universityId: org.id, collegeCode: CODE, admissionYear, last: approved.length })

  // Last semester's exam, published; this semester's, internal marks in.
  const [sem2, sem3] = await db
    .insert(universityExams)
    .values([
      { universityId: org.id, programId: program, semester: 2, name: "Semester 2 examinations", startsOn: `${c.ay.start}-05-10`, endsOn: `${c.ay.start}-05-24`, internalClosedAt: at(-210), publishedAt: at(-150) },
      { universityId: org.id, programId: program, semester: 3, name: "Semester 3 examinations", startsOn: day(20), endsOn: day(32) },
    ])
    .returning({ id: universityExams.id })
  const marks: (typeof universityMarks.$inferInsert)[] = []
  for (const s of approved) {
    for (const sub of SEMESTER_2) {
      const absent = chance(0.01)
      marks.push({ examId: sem2!.id, subjectId: subjectOf(sub.code), studentId: s.id, collegeId: c.org.id, internal: Math.round(normal((s.ability / 100) * 40, 4, 10, 40)), external: absent ? null : Math.round(normal((s.ability / 100) * 60, 8, 8, 60)), absent, internalBy: c.examCell.id, externalBy: controller!.id, updatedAt: at(-155) })
    }
    for (const sub of SEMESTER_3) {
      const max = sub.code === "CS291" ? 50 : 40
      marks.push({ examId: sem3!.id, subjectId: subjectOf(sub.code), studentId: s.id, collegeId: c.org.id, internal: Math.round(normal((s.ability / 100) * max, 4, 8, max)), internalBy: c.examCell.id, updatedAt: at(-int(1, 6)) })
    }
  }
  await insertAll(universityMarks, marks, 1000)
  console.log(`  university: Northfield affiliated, ${approved.length} registered, 2 waiting, ${marks.length} university marks`)
}
