import { createHash, randomBytes } from "node:crypto"

import { and, eq, sql } from "drizzle-orm"

import {
  DEFAULT_FEEDBACK_QUESTIONS,
  FINE,
  allocatePayment,
  feeLedger,
  financialYear,
  receiptNumber,
  reminderStep,
  type FeeHead,
  type FeeInstalment,
  type FeePaymentFacts,
} from "@workspace/judge"

import {
  accreditationPrograms,
  classSubjects,
  courseOutcomes,
  discussionPosts,
  discussionVotes,
  enrolments,
  feeConcessions,
  feeDues,
  feeHeads,
  feePayments,
  feePlans,
  feeReceiptCounters,
  feeRemindersSent,
  feedbackResponses,
  feedbackRounds,
  hostelResidents,
  orgMembers,
  organizations,
  placementApplications,
  placementCompanies,
  placementDrives,
  placementProfiles,
  programIntakes,
  programOutcomes,
  studentRecords,
  syllabi,
  transferCertificates,
  users,
} from "../index.ts"
import type { College } from "./college.ts"
import {
  SEALING,
  at,
  chance,
  day,
  db,
  emailFor,
  give,
  insertAll,
  int,
  join,
  makeUsers,
  normal,
  person,
  pick,
  remember,
  seal,
  shuffle,
  TODAY,
} from "./shared.ts"

/*
 * The college's office work, as the app records it: fees collected at the counter with
 * numbered receipts, the placement cell's drives, the inputs NIRF and NAAC need, course and
 * program outcomes, a feedback round, class discussions and a transfer certificate. Ledgers,
 * fines and dues come from the app's own rules (feeLedger, allocatePayment), so every figure
 * is what the app itself would show.
 */

const SLUG = "northfield"
const LABEL = "Northfield Institute of Technology (college)"
const today = day(0)

export async function buildCollegeErp(c: College) {
  await buildFees(c)
  await buildPlacements(c)
  await buildAccreditation(c)
  await buildOutcomes(c)
  await buildFeedbackRound(c)
  await buildDiscussions(c)
  if (SEALING) await buildTransferCertificate(c)
}

/* ---------- fees ---------- */

async function buildFees(c: College) {
  const { org, ay } = c
  // The accountant who runs payroll (college-more.ts) collects fees too.
  const [accountant] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.email, `accounts@${SLUG}.demo.invalid`))
  const prefix = "NIT"
  await db
    .update(organizations)
    .set({ feeSettings: { prefix } })
    .where(eq(organizations.id, org.id))

  const heads = await db
    .insert(feeHeads)
    .values([
      { orgId: org.id, name: "Tuition", gstRate: 0, appliesTo: "everyone", position: 0 },
      { orgId: org.id, name: "Development", gstRate: 0, appliesTo: "everyone", position: 1 },
      { orgId: org.id, name: "Examination", gstRate: 0, appliesTo: "everyone", position: 2 },
      { orgId: org.id, name: "Hostel and mess", gstRate: 0, appliesTo: "hostel", position: 3 },
    ])
    .returning()
  const head = (name: string) => heads.find((h) => h.name === name)!.id
  const headFacts: FeeHead[] = heads.map((h) => ({ id: h.id, name: h.name, gstRate: h.gstRate, appliesTo: h.appliesTo as FeeHead["appliesTo"] }))

  // One plan per batch: two semester instalments, a fine after fifteen days' grace.
  const odd = `${ay.start}-07-31`
  const even = `${ay.start + 1}-01-15`
  const plans: { id: string; batch: string; name: string; instalments: FeeInstalment[] }[] = []
  for (const b of c.batches) {
    const tuition = b.name.includes("3rd") ? 62_500 : 60_000
    const instalments: FeeInstalment[] = [
      { id: "odd", label: "Odd semester", dueOn: odd, fine: { amount: 500, graceDays: 15 }, lines: [
        { headId: head("Tuition"), amount: tuition }, { headId: head("Development"), amount: 7_500 },
        { headId: head("Examination"), amount: 2_500 }, { headId: head("Hostel and mess"), amount: 45_000 },
      ] },
      { id: "even", label: "Even semester", dueOn: even, fine: { amount: 500, graceDays: 15 }, lines: [
        { headId: head("Tuition"), amount: tuition }, { headId: head("Examination"), amount: 2_500 },
        { headId: head("Hostel and mess"), amount: 45_000 },
      ] },
    ]
    const [plan] = await db
      .insert(feePlans)
      .values({ orgId: org.id, yearId: c.yearId, name: `${b.name} fees ${ay.name}`, audience: [b.id], instalments, createdAt: at(-170) })
      .returning({ id: feePlans.id })
    plans.push({ id: plan!.id, batch: b.id, name: `${b.name} fees ${ay.name}`, instalments })
  }

  const residents = new Set(
    (await db.select({ userId: hostelResidents.userId }).from(hostelResidents).where(eq(hostelResidents.orgId, org.id))).map((r) => r.userId)
  )
  const admission = new Map(
    (await db.select({ userId: studentRecords.userId, no: studentRecords.admissionNo }).from(studentRecords).where(eq(studentRecords.orgId, org.id))).map((r) => [r.userId, r.no])
  )

  // A merit scholarship for a few: a quarter off tuition.
  const scholars = new Set(shuffle(c.students).slice(0, 6).map((s) => s.id))
  const concessions = c.students
    .filter((s) => scholars.has(s.id))
    .map((s) => ({ orgId: org.id, planId: plans.find((p) => p.batch === s.batch)!.id, studentId: s.id, headId: head("Tuition"), percent: 25, amount: null, reason: "Merit scholarship", note: "Top 5% in the previous year's results", givenBy: c.dean.id, createdAt: at(-150) }))
  await insertAll(feeConcessions, concessions)

  const payments: (typeof feePayments.$inferInsert)[] = []
  const dues: (typeof feeDues.$inferInsert)[] = []
  const reminders: (typeof feeRemindersSent.$inferInsert)[] = []
  const snapshots: { number: string }[] = []
  let sequence = 0
  for (const s of c.students) {
    const plan = plans.find((p) => p.batch === s.batch)!
    const facts = { hostel: residents.has(s.id), transport: false }
    const mine = concessions.filter((x) => x.studentId === s.id).map((x) => ({ headId: x.headId, percent: x.percent, amount: null }))
    const paid: FeePaymentFacts[] = []
    const ledgerOn = (on: string) => feeLedger({ heads: headFacts, instalments: plan.instalments, concessions: mine, payments: paid, facts, today: on })
    const pay = (offset: number, share: number, mode: "cash" | "upi" | "transfer" | "cheque", which: "odd" | "even" = "odd") => {
      const on = day(offset)
      const ledger = ledgerOn(on)
      const balance = ledger.instalments.find((i) => i.id === which)?.balance ?? 0
      const amount = share >= 100 ? balance : Math.round((balance * share) / 10_000) * 100
      if (amount <= 0) return
      const allocated = allocatePayment(ledger, amount, [which])
      if (!allocated.ok) return
      const total = allocated.allocation.reduce((n, a) => n + a.amount, 0)
      const paidAt = at(offset, int(10, 15), int(0, 59))
      sequence += 1
      const number = receiptNumber(prefix, paidAt, sequence)
      const reference = mode === "upi" ? `UPI${int(100000, 999999)}${int(100000, 999999)}` : mode === "cheque" ? `Cheque ${int(100000, 999999)}, State Bank of India` : mode === "transfer" ? `NEFT ${randomBytes(5).toString("hex").toUpperCase()}` : ""
      const snapshot = {
        number,
        date: paidAt.toISOString(),
        org: { name: "Northfield Institute of Technology", gstin: null },
        student: { name: s.name, email: s.email, admissionNo: admission.get(s.id) ?? null },
        plan: plan.name,
        mode,
        reference,
        collectedBy: accountant!.name,
        lines: allocated.allocation.map((a) => ({
          instalment: plan.instalments.find((i) => i.id === a.instalmentId)?.label ?? "",
          head: a.headId === FINE ? "Late fine" : (heads.find((h) => h.id === a.headId)?.name ?? "Fee"),
          amount: a.amount, gstRate: 0, taxable: a.amount, cgst: 0, sgst: 0,
        })),
        total,
      }
      snapshots.push(snapshot)
      payments.push({ orgId: org.id, planId: plan.id, studentId: s.id, amount: total, mode, reference, allocation: allocated.allocation, status: "paid", receiptNo: number, receipt: seal("fee-receipt", JSON.stringify(snapshot)), collectedBy: accountant!.id, paidAt, createdAt: paidAt })
      paid.push({ status: "paid", paidOn: on, allocation: allocated.allocation })
    }
    // Most paid the odd semester by its due day; some late (with the fine); a few in part or not at all.
    const kind = s.rate < 0.75 ? pick(["none", "part", "late"]) : pick(["ontime", "ontime", "ontime", "ontime", "late", "early"])
    const oddDay = Math.round((Date.parse(odd) - TODAY.getTime()) / 86_400_000)
    if (kind === "ontime" || kind === "early") pay(oddDay - int(1, 20), 100, pick(["upi", "upi", "transfer", "cash", "cheque"]))
    if (kind === "late") pay(oddDay + int(20, 45), 100, pick(["upi", "cash"]))
    if (kind === "part") pay(oddDay - int(0, 10), 50, "cash")
    if (kind === "early") pay(-int(1, 20), 100, "upi", "even")
    const ledger = ledgerOn(today)
    if (ledger.balance > 0)
      dues.push({ orgId: org.id, studentId: s.id, planId: plan.id, owed: ledger.balance, overdue: ledger.overdue, daysLate: Math.max(0, ...ledger.instalments.map((i) => i.daysOverdue)), computedAt: at(0, 2) })
    for (const inst of ledger.instalments) {
      if (inst.balance <= 0) continue
      const step = reminderStep(inst.dueOn, today, inst.balance)
      if (step) reminders.push({ planId: plan.id, studentId: s.id, instalmentId: inst.id, step, sentAt: at(-1, 7) })
    }
  }
  // One counter mistake, cancelled with its reason (the number is kept).
  const at0 = payments.findIndex((p) => p.mode === "cash")
  if (at0 >= 0) {
    const mistake = payments[at0]!
    sequence += 1
    const number = receiptNumber(prefix, mistake.paidAt as Date, sequence)
    payments.push({ ...mistake, receiptNo: number, status: "cancelled", cancelReason: "Entered twice at the counter", receipt: seal("fee-receipt", JSON.stringify({ ...snapshots[at0], number })) })
  }
  await insertAll(feePayments, payments)
  await db.insert(feeReceiptCounters).values({ orgId: org.id, financialYear: financialYear(TODAY), last: sequence })
  await insertAll(feeDues, dues)
  await insertAll(feeRemindersSent, reminders)
  console.log(`  college fees: ${payments.length} receipts, ${dues.length} students owing${SEALING ? "" : " (receipts not sealed: no NEXTAUTH_SECRET)"}`)
}

/* ---------- placements ---------- */

async function buildPlacements(c: College) {
  const { org, ay } = c
  const [officer] = await makeUsers([{ name: person().name, email: emailFor("placements", SLUG) }])
  await join(org, [officer!])
  await give(org, officer!, "placement_officer")
  remember(LABEL, "Placement officer", officer!)
  const companies = await db
    .insert(placementCompanies)
    .values([
      { orgId: org.id, name: "Zoho", website: "https://www.zoho.com", sector: "Software products", contact: "campus@zoho.example" },
      { orgId: org.id, name: "Freshworks", website: "https://www.freshworks.com", sector: "Software products", contact: "university@freshworks.example" },
      { orgId: org.id, name: "Tata Consultancy Services", website: "https://www.tcs.com", sector: "IT services", contact: "" },
      { orgId: org.id, name: "Bosch Global Software", website: "https://www.bosch-softwaretechnologies.com", sector: "Embedded", contact: "" },
    ])
    .returning({ id: placementCompanies.id, name: placementCompanies.name })
  const company = (name: string) => companies.find((x) => x.name === name)!.id
  const third = c.batches.find((b) => b.name === "CSE 3rd year")!
  const second = c.batches.filter((b) => b.name.includes("2nd"))
  const passing = ay.start + 2

  // Profiles: résumé, skills and passing-out year; one has opted out.
  const people = c.students
  const thirdYears = people.filter((s) => s.batch === third.id)
  await insertAll(placementProfiles, people.map((s, i) => ({
    orgId: org.id, userId: s.id,
    resumeUrl: s.batch === third.id ? `https://resumes.northfield.example/${s.email.split("@")[0]}.pdf` : "",
    skills: s.batch === third.id ? shuffle(["Java", "Python", "C++", "SQL", "React", "Spring Boot", "Machine learning", "Linux", "Embedded C"]).slice(0, int(2, 4)).join(", ") : "",
    note: "",
    optedOut: s.batch === third.id && i % 29 === 7,
    passingYear: s.batch === third.id ? passing : second.some((b) => b.id === s.batch) ? passing + 1 : null,
    updatedAt: at(-int(5, 60)),
  })))

  const rounds = [
    { id: "aptitude", name: "Aptitude test", kind: "recorded" as const },
    { id: "technical", name: "Technical interview", kind: "recorded" as const },
    { id: "hr", name: "HR interview", kind: "recorded" as const },
  ]
  const [ppo, intern, mass] = await db
    .insert(placementDrives)
    .values([
      { orgId: org.id, companyId: company("Freshworks"), title: "Pre-placement offers: Software engineer", role: "Software engineer", kind: "full_time", ctc: 12, location: "Chennai", description: "Offers for third-year students who interned with Freshworks this summer.", opensAt: at(-60), closesAt: at(-45), audience: [third.id], passingYear: passing, minCgpa: 7.5, maxBacklogs: 0, rounds: rounds.slice(1), status: "completed", createdBy: officer!.id, createdAt: at(-62) },
      { orgId: org.id, companyId: company("Zoho"), title: "Summer internship 2027", role: "Software developer intern", kind: "internship", stipend: 30_000, location: "Chennai", description: "Eight weeks, May to July. Aptitude test on campus, then interviews.", opensAt: at(-12), closesAt: at(9), audience: [third.id], passingYear: passing, minCgpa: 6.5, maxBacklogs: 1, rounds, status: "open", createdBy: officer!.id, createdAt: at(-14) },
      { orgId: org.id, companyId: company("Tata Consultancy Services"), title: "National qualifier test", role: "Systems engineer", kind: "full_time", ctc: 3.6, location: "Pan India", description: "Opens in January for the batch passing out next year.", opensAt: at(40), closesAt: at(55), audience: [third.id], passingYear: passing, minCgpa: 6, maxBacklogs: 2, rounds: rounds.slice(0, 2), status: "draft", createdBy: officer!.id, createdAt: at(-3) },
    ])
    .returning({ id: placementDrives.id })
  void mass
  const eligible = thirdYears.filter((_, i) => i % 29 !== 7)
  const apps: (typeof placementApplications.$inferInsert)[] = []
  // Pre-placement offers: eight interviewed, four offered (three accepted, one declined).
  eligible.slice(0, 8).forEach((s, i) => {
    const offered = i < 4
    apps.push({
      orgId: org.id, driveId: ppo!.id, studentId: s.id,
      status: offered ? (i === 3 ? "declined" : "accepted") : "not_selected",
      round: offered ? 2 : 1,
      results: offered ? { technical: { passed: true }, hr: { passed: true } } : { technical: { passed: false } },
      offerCtc: offered ? 12 : null, offeredOn: offered ? day(-40) : null, offerNote: offered ? "Joining in July after graduation." : "",
      appliedAt: at(-55), updatedAt: at(-38),
    })
  })
  // The internship drive, under way: most applied, the aptitude test is done.
  eligible.filter(() => chance(0.8)).forEach((s) => {
    const cleared = s.ability > 60
    apps.push({
      orgId: org.id, driveId: intern!.id, studentId: s.id,
      status: cleared ? "in_process" : "not_selected",
      round: cleared ? 1 : 0,
      results: { aptitude: { passed: cleared, score: Math.round(normal(s.ability, 10, 20, 100)) } },
      appliedAt: at(-int(3, 11)), updatedAt: at(-2),
    })
  })
  await insertAll(placementApplications, apps)
  console.log(`  college placements: ${companies.length} companies, 3 drives, ${apps.length} applications`)
}

/* ---------- NIRF and NAAC inputs ---------- */

async function buildAccreditation(c: College) {
  const { org } = c
  const [iqac] = await makeUsers([{ name: `Dr. ${person().name}`, email: emailFor("iqac", SLUG) }])
  await join(org, [iqac!])
  await give(org, iqac!, "iqac_coordinator")
  remember(LABEL, "IQAC coordinator (NIRF and NAAC)", iqac!)
  await insertAll(accreditationPrograms, [
    { orgId: org.id, groupId: c.departments.cse, level: "ug", durationYears: 4 },
    { orgId: org.id, groupId: c.departments.ece, level: "ug", durationYears: 4 },
  ])
  await insertAll(programIntakes, [
    { groupId: c.departments.cse, yearId: c.yearId, sanctioned: 66 },
    { groupId: c.departments.ece, yearId: c.yearId, sanctioned: 33 },
  ])
  await db
    .update(organizations)
    .set({ moduleSettings: sql`module_settings || ${JSON.stringify({ accreditation: { state: "Karnataka" } })}::jsonb` })
    .where(eq(organizations.id, org.id))
  // Category and home state on student records, as the office enters them.
  const categories = ["general", "general", "general", "obc", "obc", "sc", "st", "ews"]
  const states = ["Karnataka", "Karnataka", "Karnataka", "Karnataka", "Andhra Pradesh", "Telangana", "Maharashtra", "Kerala", "Bihar"]
  for (const s of c.students)
    await db
      .update(studentRecords)
      .set({ category: pick(categories), homeState: pick(states) })
      .where(and(eq(studentRecords.orgId, org.id), eq(studentRecords.userId, s.id)))
  // Faculty qualifications, experience and terms (what NIRF's faculty table counts).
  for (const [i, f] of c.faculty.entries())
    await db
      .update(orgMembers)
      .set({ profile: { designation: i % 4 === 0 ? "Associate professor" : "Assistant professor", qualification: i % 3 === 0 ? "pg" : "phd", priorYears: String(int(1, 12)), employment: i % 6 === 5 ? "contract" : "regular", joinedOn: day(-int(400, 3000)) } })
      .where(and(eq(orgMembers.orgId, org.id), eq(orgMembers.userId, f.id)))
  console.log("  college NIRF and NAAC: 2 programs with intakes, categories, faculty qualifications")
}

/* ---------- outcomes ---------- */

const POS = [
  "Engineering knowledge", "Problem analysis", "Design and development of solutions", "Conduct investigations of complex problems",
  "Modern tool usage", "The engineer and society", "Environment and sustainability", "Ethics", "Individual and team work",
  "Communication", "Project management and finance", "Life-long learning",
]

async function buildOutcomes(c: College) {
  const { org } = c
  const pos = await db
    .insert(programOutcomes)
    .values(POS.map((title, i) => ({ orgId: org.id, code: `PO${i + 1}`, title, position: i })))
    .returning({ id: programOutcomes.id })
  const cse2 = c.batches.find((b) => b.name === "CSE 2nd year")!
  await insertAll(courseOutcomes, [
    ["Analyse the running time of algorithms on arrays, lists and trees", { [pos[0]!.id]: 3, [pos[1]!.id]: 3 }],
    ["Choose a data structure suited to a problem and justify it", { [pos[1]!.id]: 2, [pos[2]!.id]: 3 }],
    ["Design and query a normalised relational database", { [pos[2]!.id]: 3, [pos[4]!.id]: 2 }],
    ["Work in a pair to build and test a small program", { [pos[8]!.id]: 2, [pos[9]!.id]: 1 }],
  ].map(([title, mapping], i) => ({ orgId: org.id, groupId: cse2.id, code: `CO${i + 1}`, title: title as string, position: i, mapping: mapping as Record<string, number> })))
  // The batch's syllabus with planned weeks, so the teaching log has something to follow.
  await insertAll(syllabi, [{
    orgId: org.id, groupId: cse2.id, updatedAt: at(-120),
    topics: ["Arrays and complexity", "Linked lists", "Stacks and queues", "Trees", "Heaps and priority queues", "Hashing", "Graphs: traversal", "Graphs: shortest paths", "Sorting", "Revision"]
      .map((title, i) => ({ id: `t${i + 1}`, title, plannedFor: day(-120 + i * 14) })),
  }])
  console.log("  college outcomes: 12 POs, 4 COs mapped, a syllabus")
}

/* ---------- a feedback round ---------- */

async function buildFeedbackRound(c: College) {
  const { org } = c
  const [round] = await db
    .insert(feedbackRounds)
    .values({ orgId: org.id, title: "Mid-semester feedback", description: "Your answers are anonymous: teachers see averages once at least three of you have answered.", groupIds: c.batches.map((b) => b.id), questions: DEFAULT_FEEDBACK_QUESTIONS, opensAt: at(-20), closesAt: at(6), createdBy: c.dean.id, createdAt: at(-21) })
    .returning({ id: feedbackRounds.id })
  const taught = await db
    .select({ id: classSubjects.id, groupId: classSubjects.groupId, teacherId: classSubjects.teacherId })
    .from(classSubjects)
    .where(eq(classSubjects.orgId, org.id))
  const comments = ["Explains with good examples.", "Could go a little slower in the second half.", "Please share the slides before class.", "The lab sessions are really useful.", ""]
  const rows: (typeof feedbackResponses.$inferInsert)[] = []
  for (const s of c.students) {
    if (!chance(0.7)) continue
    for (const t of taught.filter((x) => x.groupId === s.batch && x.teacherId)) {
      const base = int(3, 5)
      const answers: Record<string, number | string> = {}
      for (const q of DEFAULT_FEEDBACK_QUESTIONS) {
        const said = q.kind === "rating" ? Math.max(1, Math.min(5, base + int(-1, 1))) : pick(comments)
        if (said !== "") answers[q.id] = said
      }
      rows.push({ roundId: round!.id, studentId: s.id, classSubjectId: t.id, teacherId: t.teacherId!, answers, createdAt: at(-int(1, 18)) })
    }
  }
  await insertAll(feedbackResponses, rows)
  console.log(`  college feedback round: ${rows.length} answers`)
}

/* ---------- class discussions ---------- */

async function buildDiscussions(c: College) {
  const { org } = c
  const cse2 = c.batches.find((b) => b.name === "CSE 2nd year")!
  const teacher = c.faculty[0]!
  const kids = c.students.filter((s) => s.batch === cse2.id)
  const post = async (v: Partial<typeof discussionPosts.$inferInsert> & { body: string }) => {
    const [row] = await db.insert(discussionPosts).values({ orgId: org.id, groupId: cse2.id, ...v }).returning({ id: discussionPosts.id })
    return row!.id
  }
  const pinned = await post({ authorId: teacher.id, title: "Lab record submission", body: "Submit your **Data Structures Lab** record by Friday. Each program needs its output pasted below it.", pinned: true, createdAt: at(-9), activityAt: at(-2) })
  await post({ parentId: pinned, authorId: kids[1]!.id, body: "Can we submit the record as a PDF instead of on paper?", createdAt: at(-8) })
  const yes = await post({ parentId: pinned, authorId: teacher.id, body: "Yes, a single PDF is fine. Name it with your roll number.", createdAt: at(-8, 14) })
  await db.update(discussionPosts).set({ answerId: yes }).where(eq(discussionPosts.id, pinned))
  const q = await post({ authorId: kids[2]!.id, title: "Why is deleting from a heap O(log n)?", body: "I get that we swap the last element to the root, but why does sifting down only take log n steps?", createdAt: at(-5), activityAt: at(-4) })
  const reply = await post({ parentId: q, authorId: kids[3]!.id, body: "Each swap moves it one level down, and a heap with n elements has about log₂ n levels.", createdAt: at(-4) })
  await post({ authorId: kids[4]!.id, anonymous: true, title: "Is the mid-semester syllabus till hashing?", body: "Asking for a friend 🙂", createdAt: at(-3), activityAt: at(-3) })
  await insertAll(discussionVotes, kids.slice(5, 14).map((k) => ({ postId: reply, userId: k.id })).concat(kids.slice(14, 18).map((k) => ({ postId: q, userId: k.id }))))
  console.log("  college discussions: 3 threads with replies and votes")
}

/* ---------- a transfer certificate (sealed as issued) ---------- */

async function buildTransferCertificate(c: College) {
  const { org, ay } = c
  const leaver = c.students.find((s) => s.batch === c.batches.find((b) => b.name === "ECE 2nd year")!.id)!
  const [rec] = await db.select().from(studentRecords).where(and(eq(studentRecords.orgId, org.id), eq(studentRecords.userId, leaver.id)))
  const [enrol] = await db.select({ rollNo: enrolments.rollNo }).from(enrolments).where(and(eq(enrolments.orgId, org.id), eq(enrolments.userId, leaver.id)))
  const details = {
    name: leaver.name, admissionNo: rec?.admissionNo ?? "", gender: rec?.gender ?? "", birthDate: rec?.birthDate ?? "",
    admittedOn: rec?.admittedOn ?? "", parents: [], lastClass: "ECE 2nd year", lastYear: ay.name, rollNo: enrol?.rollNo ?? null,
  }
  await db.insert(transferCertificates).values({
    orgId: org.id, userId: leaver.id, number: `TC-${TODAY.getUTCFullYear()}-0001`, issuedOn: day(-6), leavingDate: day(-7),
    reason: "Family moving to Pune", conduct: "Good", remarks: "", details: seal("transfer certificate", JSON.stringify(details))!,
    issuedBy: c.admissionsOffice.id, createdAt: at(-6),
  })
  console.log("  college: a transfer certificate")
}

/** A short random token, as invites and keys use. */
export const token = (bytes = 18) => randomBytes(bytes).toString("base64url")
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
