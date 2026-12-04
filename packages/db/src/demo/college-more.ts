import {
  STARTING_PAYROLL_RULES,
  payrollLine,
  payrollYear,
  runTotals,
  startingRules,
  storedLine,
  type SalaryComponent,
} from "@workspace/judge"
import { sql } from "drizzle-orm"

import {
  alumni,
  alumniInterests,
  alumniPosts,
  organizations,
  payrollLines,
  payrollRuns,
  researchAuthors,
  researchOutputs,
  salaryStructures,
  staffPay,
} from "../index.ts"
import type { College } from "./college.ts"
import { COLLEGE_LABEL as LABEL, COLLEGE_SLUG as SLUG } from "./college.ts"
import {
  at,
  chance,
  db,
  emailFor,
  give,
  insertAll,
  int,
  join,
  makeUsers,
  person,
  pick,
  remember,
  shuffle,
} from "./shared.ts"

/*
 * The college's alumni network, research records and staff payroll: a few years of graduates with
 * their profiles and posts, faculty's verified and waiting research, and two approved months of
 * payroll. Demo content, labelled as such like the rest.
 */

const COMPANIES = ["Infosys", "TCS", "Wipro", "Accenture", "Zoho", "Freshworks", "Flipkart", "Amazon", "Bosch", "Qualcomm", "Texas Instruments", "Siemens"]
const ROLES = ["Software engineer", "Associate consultant", "Systems engineer", "Data analyst", "Embedded engineer", "Product engineer"]
const CITIES = ["Bengaluru", "Hyderabad", "Pune", "Chennai", "Mysuru", "Mumbai", "Noida"]

export async function buildCollegeExtras(c: College) {
  await buildAlumni(c)
  await buildResearch(c)
  await buildPayroll(c)
}

async function buildAlumni(c: College) {
  const { org, ay } = c
  const [office] = await makeUsers([{ name: person().name, email: emailFor("alumni.office", SLUG) }])
  await join(org, [office!])
  await give(org, office!, "alumni_office")
  remember(LABEL, "Alumni office", office!)
  const people = Array.from({ length: 48 }, () => person())
  const grads = await makeUsers(people.map((p, i) => ({ name: p.name, email: emailFor(i === 0 ? "alumnus" : `${p.first}.${p.last}.alumni`, SLUG) })))
  await join(org, grads)
  remember(LABEL, "Alumnus", grads[0]!)
  const rows = grads.map((g, i) => {
    const told = i === 0 || chance(0.6)
    const studying = told && chance(0.15)
    const listed = i === 0 || (told && chance(0.75))
    return {
      orgId: org.id,
      userId: g.id,
      passingYear: ay.start - 1 - (i % 4),
      branch: i % 3 === 2 ? "Electronics and Communication" : "Computer Science and Engineering",
      source: "added" as const,
      company: told && !studying ? pick(COMPANIES) : "",
      role: told && !studying ? pick(ROLES) : "",
      city: told ? pick(CITIES) : "",
      higherStudies: studying ? pick(["IIT Madras, MTech", "IISc Bengaluru, MTech", "Georgia Tech, MS", "IIM Bangalore, MBA"]) : "",
      note: told && chance(0.4) ? pick(["Happy to mentor juniors on interviews.", "Can refer for openings at my company.", "Glad to talk about higher studies abroad."]) : "",
      listed,
      contactable: listed && chance(0.4),
      profileUpdatedAt: told ? at(-int(5, 300)) : null,
    }
  })
  await insertAll(alumni, rows)
  const jobsBy = rows.filter((r) => r.company && r.listed).slice(0, 3)
  const posts = await db
    .insert(alumniPosts)
    .values([
      { orgId: org.id, authorId: office!.id, kind: "notice" as const, title: "Update your alumni profile", body: "Tell us where you are now: it helps current students and our NAAC report.", createdAt: at(-20) },
      { orgId: org.id, authorId: office!.id, kind: "event" as const, title: `Alumni meet ${ay.start + 1}`, body: "Dinner and a campus tour for every batch. Bring your family.", startsAt: at(35, 12), endsAt: at(35, 16), location: "Main auditorium", createdAt: at(-6) },
      ...jobsBy.map((r, i) => ({
        orgId: org.id,
        authorId: r.userId,
        kind: "job" as const,
        title: i === 1 ? "Summer intern, platform team" : `${r.role} (freshers)`,
        jobType: i === 1 ? ("internship" as const) : ("job" as const),
        company: r.company,
        location: r.city,
        apply: `https://careers.example.com/${r.company.toLowerCase().replace(/\s+/g, "-")}`,
        body: "Referral from an alumnus: mention my name when you apply.",
        closesOn: new Date(at(int(10, 40)).getTime()).toISOString().slice(0, 10),
        createdAt: at(-int(1, 12)),
      })),
    ])
    .returning({ id: alumniPosts.id, kind: alumniPosts.kind })
  const firstJob = posts.find((p) => p.kind === "job")
  if (firstJob)
    await insertAll(alumniInterests, shuffle(c.students).slice(0, 6).map((s) => ({ postId: firstJob.id, userId: s.id, createdAt: at(-int(0, 5)) })))
}

async function buildResearch(c: College) {
  const { org, ay, faculty, hodCse, hodEce, dean } = c
  const [cell] = await makeUsers([{ name: `Dr. ${person().name}`, email: emailFor("research.cell", SLUG) }])
  await join(org, [cell!])
  await give(org, cell!, "research_coordinator")
  remember(LABEL, "Research coordinator", cell!)
  const teachers = [hodCse, hodEce, ...faculty.slice(0, 6)]
  const y = ay.start
  const fy = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, "0")}`
  const records: { row: Omit<typeof researchOutputs.$inferInsert, "orgId">; by: number[] }[] = [
    ...Array.from({ length: 10 }, (_, i) => ({
      row: {
        kind: (i % 3 === 2 ? "conference" : "journal") as "journal" | "conference",
        title: pick(["Graph neural networks for traffic prediction", "Low-power design of a RISC-V core", "Federated learning on edge devices", "Energy-aware scheduling in data centres", "Detecting fake news with transformers", "A survey of post-quantum cryptography", "Antenna design for 5G small cells", "Explainable models for crop yield"]) + (i > 7 ? " (extended)" : ""),
        year: y - (i % 4),
        doi: `10.5555/northfield.demo.${i + 1}`,
        venue: i % 3 === 2 ? "IEEE International Conference on Computing" : pick(["IEEE Access", "Journal of Systems Architecture", "Expert Systems with Applications", "Indian Journal of Engineering"]),
        indexed: i % 2 === 0 ? ["scopus", "ugc_care"] : ["ugc_care"],
        authors: [],
        citations: int(0, 40),
        citationsAt: at(-int(2, 20)),
        status: (i < 8 ? "verified" : "submitted") as "verified" | "submitted",
      },
      by: [i % teachers.length, (i + 3) % teachers.length],
    })),
    { row: { kind: "patent", title: "A low-cost soil moisture sensor with self-calibration", year: y - 1, details: { number: "202441012345", status: "published", filedOn: `${y - 2}-08-12`, publishedOn: `${y - 1}-03-01`, grantedOn: "" }, status: "verified" }, by: [1] },
    { row: { kind: "project", title: "Smart irrigation for small farms", details: { agency: "Department of Science and Technology", agencyType: "government", role: "pi", sanctioned: 2500000, startsOn: `${y - 2}-10-01`, endsOn: `${y + 1}-09-30`, received: { [fy(y - 2)]: 1000000, [fy(y - 1)]: 800000 } }, status: "verified" }, by: [1, 4] },
    { row: { kind: "consultancy", title: "Network security audit for a district hospital", details: { client: "District hospital", received: { [fy(y - 1)]: 350000 } }, status: "verified" }, by: [0] },
    { row: { kind: "phd", title: "Scheduling for heterogeneous edge clusters", details: { scholar: "R. Prakash", status: "registered", registeredOn: `${y - 2}-01-15`, awardedOn: "" }, status: "verified" }, by: [0] },
  ]
  for (const r of records) {
    const verified = r.row.status === "verified"
    const [out] = await db
      .insert(researchOutputs)
      .values({ ...r.row, orgId: org.id, createdBy: teachers[r.by[0]!]!.id, verifiedBy: verified ? cell!.id : null, verifiedAt: verified ? at(-int(3, 60)) : null })
      .returning({ id: researchOutputs.id })
    await insertAll(researchAuthors, [...new Set(r.by)].map((t, position) => ({ outputId: out!.id, userId: teachers[t]!.id, position })))
  }
  void dean
}

const STRUCTURE: SalaryComponent[] = [
  { key: "basic", name: "Basic", type: "earning", calc: "fixed", pf: true, esi: true, taxable: true, prorated: true },
  { key: "da", name: "DA", type: "earning", calc: "percent_of_basic", percent: 50, pf: true, esi: true, taxable: true, prorated: true },
  { key: "hra", name: "HRA", type: "earning", calc: "percent_of_basic", percent: 20, pf: false, esi: true, taxable: true, prorated: true },
  { key: "special", name: "Special allowance", type: "earning", calc: "fixed", pf: false, esi: true, taxable: true, prorated: true },
]

async function buildPayroll(c: College) {
  const { org, owner, dean, hodCse, hodEce, faculty } = c
  const [accountant] = await makeUsers([{ name: person().name, email: emailFor("accounts", SLUG) }])
  await join(org, [accountant!])
  await give(org, accountant!, "accountant")
  remember(LABEL, "Accountant (prepares payroll)", accountant!)
  await db
    .update(organizations)
    .set({ moduleSettings: sql`coalesce(${organizations.moduleSettings}, '{}'::jsonb) || ${JSON.stringify({ payroll: { state: "Karnataka", pfBasis: "ceiling", payDay: 1, debitAccount: "" } })}::jsonb` })
    .where(sql`${organizations.id} = ${org.id}`)
  const [structure] = await db
    .insert(salaryStructures)
    .values({ orgId: org.id, name: "Teaching staff", components: STRUCTURE as unknown as Record<string, unknown>[] })
    .returning({ id: salaryStructures.id })
  const staff = [
    { u: dean, basic: 95000, special: 15000 },
    { u: hodCse, basic: 80000, special: 12000 },
    { u: hodEce, basic: 78000, special: 12000 },
    ...faculty.map((u, i) => ({ u, basic: 42000 + (i % 5) * 4000, special: 6000 })),
  ]
  // Every month of this financial year before this one (from April; in April, last year's last
  // two), prepared by the accountant and approved by the principal, so tax so far is real.
  const now = new Date()
  const back = now.getUTCMonth() >= 3 ? now.getUTCMonth() - 3 : now.getUTCMonth() + 9
  const months = Array.from({ length: back || 2 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (back || 2) + i, 1))
    return d.toISOString().slice(0, 7)
  })
  const genderOf = () => (chance(0.45) ? "female" : "male")
  const pay = staff.map((s) => ({
    orgId: org.id,
    userId: s.u.id,
    structureId: structure!.id,
    amounts: { basic: s.basic, special: s.special },
    regime: (chance(0.8) ? "new" : "old") as "new" | "old",
    declared: 0,
    gender: genderOf(),
    ifsc: "",
    fromDate: `${months[0]}-01`,
  }))
  await insertAll(staffPay, pay)
  const sofar = new Map<string, { taxable: number; tds: number }>()
  for (const month of months) {
    const fy = payrollYear(month)
    const rules = STARTING_PAYROLL_RULES[fy] ?? startingRules()
    const lines = pay.map((p) => {
      const before = sofar.get(p.userId) ?? { taxable: 0, tds: 0 }
      const line = payrollLine({
        rules,
        structure: STRUCTURE,
        amounts: p.amounts,
        month,
        unpaidDays: chance(0.1) ? 1 : 0,
        state: "Karnataka",
        pfBasis: "ceiling",
        gender: p.gender,
        regime: p.regime,
        declared: p.declared,
        adjustments: [],
        sofar: before,
      })
      const stored = storedLine(line, rules)
      sofar.set(p.userId, { taxable: before.taxable + stored.detail.taxable, tds: before.tds + stored.tds })
      return { userId: p.userId, stored }
    })
    const [run] = await db
      .insert(payrollRuns)
      .values({
        orgId: org.id,
        month,
        status: "approved",
        preparedBy: accountant!.id,
        preparedAt: new Date(`${month}-26T10:00:00Z`),
        approvedBy: owner.id,
        approvedAt: new Date(`${month}-27T11:00:00Z`),
        totals: runTotals(lines.map((l) => l.stored)),
      })
      .returning({ id: payrollRuns.id })
    await insertAll(payrollLines, lines.map((l) => ({ runId: run!.id, userId: l.userId, ...l.stored, detail: l.stored.detail as unknown as Record<string, unknown>, adjustments: [] })))
  }
}
