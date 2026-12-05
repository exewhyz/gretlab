import { randomBytes } from "node:crypto"

import { and, asc, eq, sql } from "drizzle-orm"

import {
  courseAttempts,
  courseCheckpointItems,
  courseCheckpoints,
  courseItems,
  courseModules,
  courseProjectSubmissions,
  courseQuizAnswers,
  courseReadingProgress,
  courseReadings,
  courses,
  organizations,
  questions,
} from "../index.ts"
import { at, chance, db, insertAll, int, pick } from "./shared.ts"

/*
 * Course work in the company's training: lesson pages to read (and who has read them), a
 * timed quiz checkpoint with everyone's attempts and answers, and a project checkpoint in
 * Secure coding with repositories handed in and marked.
 */

const READINGS = [
  { title: "Why security is everyone's job", body: "Most breaches start with a person, not a server: a reused password, a link clicked in a hurry, a laptop left in a cab.\n\nThis module covers the three habits that stop most of them:\n\n- **Pause** before clicking a link that asks you to sign in.\n- **Use a password manager**, so every password is long and different.\n- **Report** anything odd to security@ straight away. Early reports are what let us act." },
  { title: "Reporting an incident", body: "If something looks wrong, report it, even if you're not sure.\n\n1. Don't try to fix it yourself.\n2. Write down what you saw and when.\n3. Email security@ or call the security desk.\n\nYou will never be blamed for reporting." },
]

export async function buildCourseWork() {
  const [acme] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, "acme"))
  const list = await db.select({ id: courses.id, title: courses.title }).from(courses).where(eq(courses.orgId, acme!.id))
  const infosec = list.find((c) => c.title.startsWith("Information security"))!
  const secure = list.find((c) => c.title.startsWith("Secure coding")) ?? list[list.length - 1]!
  const moduleOf = async (courseId: string) => (await db.select({ id: courseModules.id }).from(courseModules).where(eq(courseModules.courseId, courseId)).orderBy(asc(courseModules.position)))[0]!.id
  const employees = (await db.execute(sql`
    select m.user_id as id from org_members m
    where m.org_id = ${acme!.id} and m.status = 'active'
      and not exists (select 1 from role_assignments ra join org_roles r on r.id = ra.role_id where ra.user_id = m.user_id and r.org_id = m.org_id and r.system_key in ('owner', 'admin'))`)) as unknown as { id: string }[]
  const [trainer] = (await db.execute(sql`
    select ra.user_id as id from role_assignments ra join org_roles r on r.id = ra.role_id
    where r.org_id = ${acme!.id} and r.system_key = 'owner' limit 1`)) as unknown as { id: string }[]

  // Readings in Information security, after its questions.
  const mod = await moduleOf(infosec.id)
  const [{ n } = { n: "0" }] = (await db.execute(sql`select count(*) as n from course_items where module_id = ${mod}`)) as unknown as { n: string }[]
  const readings = await db.insert(courseReadings).values(READINGS.map((r) => ({ courseId: infosec.id, ...r, createdAt: at(-70), updatedAt: at(-70) }))).returning({ id: courseReadings.id })
  await insertAll(courseItems, readings.map((r, i) => ({ moduleId: mod, itemType: "reading" as const, itemId: r.id, position: Number(n) + i })))
  await insertAll(courseReadingProgress, employees.filter(() => chance(0.6)).flatMap((e) => readings.map((r) => ({ readingId: r.id, userId: e.id, doneAt: at(-int(2, 40)) }))))

  // A timed quiz on the module's own questions: one attempt each.
  const qs = await db
    .select({ id: questions.id, correct: questions.correct, options: questions.options })
    .from(courseItems)
    .innerJoin(questions, eq(questions.id, courseItems.itemId))
    .where(and(eq(courseItems.moduleId, mod), eq(courseItems.itemType, "question")))
  const [quiz] = await db.insert(courseCheckpoints).values({ moduleId: mod, kind: "quiz", title: "Module 1 check", instructions: "Fifteen minutes, one attempt.", timeLimit: 15, weight: 1, points: qs.length }).returning({ id: courseCheckpoints.id })
  await insertAll(courseCheckpointItems, qs.map((q, i) => ({ checkpointId: quiz!.id, itemType: "question" as const, itemId: q.id, points: 1, position: i })))
  const attempts: (typeof courseAttempts.$inferInsert)[] = []
  const answers: (typeof courseQuizAnswers.$inferInsert)[] = []
  for (const e of employees.filter(() => chance(0.5))) {
    const started = at(-int(2, 30), int(10, 17))
    const finished = new Date(started.getTime() + int(4, 14) * 60_000)
    attempts.push({ checkpointId: quiz!.id, userId: e.id, startedAt: started, endsAt: new Date(started.getTime() + 15 * 60_000), finishedAt: finished })
    for (const q of qs) {
      const wrongOne = (q.options as { id: string }[]).find((o) => !q.correct.includes(o.id))?.id ?? "a"
      answers.push({ checkpointId: quiz!.id, userId: e.id, questionId: q.id, answer: chance(0.8) ? q.correct : [wrongOne], answeredAt: new Date(started.getTime() + int(1, 4) * 60_000) })
    }
  }
  await insertAll(courseAttempts, attempts)
  await insertAll(courseQuizAnswers, answers)

  // A project in Secure coding: a repository with the fix, handed in and marked.
  const [projectCheckpoint] = await db.insert(courseCheckpoints).values({ moduleId: await moduleOf(secure.id), kind: "project", title: "Fix the vulnerable endpoint", instructions: "Fork the training repository, fix the SQL injection in `/search`, add a test that fails before the fix, and hand in the commit.", weight: 2, points: 100 }).returning({ id: courseCheckpoints.id })
  await insertAll(courseProjectSubmissions, employees.filter(() => chance(0.25)).map((e, i) => {
    const marked = i % 2 === 0
    return { checkpointId: projectCheckpoint!.id, userId: e.id, repoUrl: `https://github.com/acme-training/search-fix-${i + 1}`, ref: "main", commitSha: randomBytes(20).toString("hex"), note: "", submittedAt: at(-int(1, 12)), mark: marked ? int(60, 100) : null, feedback: marked ? pick(["Good fix and a clear test.", "Fixed, but the test doesn't fail before the fix."]) : "", markedBy: marked ? trainer!.id : null, markedAt: marked ? at(-1) : null }
  }))
  console.log(`  company course work: ${readings.length} readings, ${attempts.length} quiz attempts, a project checkpoint`)
}
