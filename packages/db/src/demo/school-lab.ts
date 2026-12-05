import { randomBytes } from "node:crypto"

import { and, eq, inArray, sql } from "drizzle-orm"

import { contestRatings, INITIAL_RATING } from "@workspace/judge"

import {
  assignmentExtensions,
  assignmentProblems,
  assignmentProjects,
  assignmentQuestions,
  assignments,
  collectionItems,
  collections,
  contestAnswers,
  contestParticipants,
  contestQuestions,
  contestVirtuals,
  contests,
  draftSnapshots,
  drafts,
  examEvents,
  examSessions,
  feedbackSnippets,
  peerReviews,
  problemListItems,
  problemLists,
  problemNotes,
  projectSubmissions,
  questions,
  quizResponses,
  ratingChanges,
  rubricMarks,
  sessionFeedback,
  submissionComments,
  submissions,
  teachingSessions,
  templates,
} from "../index.ts"
import { accepted, wrong, type Problem } from "./cohort.ts"
import type { SchoolResult } from "./school.ts"
import { at, chance, day, db, insertAll, int, pick, random, shuffle } from "./shared.ts"

/*
 * What a Grade 10 computer teacher and their students do in the coding lab beyond the two
 * assignments and the contest coding.ts makes: a quiz from the school's question bank, a lab
 * exam taken in one sitting, a mini project handed in on GitHub, rubric marks, line comments
 * and peer reviews on last week's assignment, an extension, saved drafts, notes, the contest's
 * questions and ratings, a template, a collection, a study plan and ratings of classes.
 */

const hex = (n: number) => randomBytes(n).toString("hex")

export async function buildSchoolLab(school: SchoolResult, library: Problem[]) {
  const { org } = school
  const kids = school.students
  const [teacher] = (await db.execute(sql`
    select ra.user_id as id from role_assignments ra join org_roles r on r.id = ra.role_id
    join org_groups g on g.id = ra.group_id
    where r.org_id = ${org.id} and r.template_key = 'subject_teacher' and g.parent_id = ${school.grade10}
    order by ra.user_id limit 1`)) as unknown as { id: string }[]
  const teacherId = teacher!.id
  const bySlug = async (slug: string) => (await db.select({ id: assignments.id }).from(assignments).where(eq(assignments.slug, slug)))[0]!.id
  const closed = await bySlug("greenwood-g10-python-basics")
  const open = await bySlug("greenwood-g10-conditions")
  const audience = [[school.grade10]]

  // ---------- the question bank and a quiz
  const qs = await db
    .insert(questions)
    .values([
      { orgId: org.id, title: "Floor division", kind: "single" as const, prompt: "What does `print(7 // 2)` show?", options: [{ id: "a", text: "3" }, { id: "b", text: "3.5" }, { id: "c", text: "4" }], correct: ["a"], explanation: "`//` divides and drops the fraction.", points: 1, sharing: "owner" as const, tags: ["python", "operators"] },
      { orgId: org.id, title: "Variable names", kind: "multiple" as const, prompt: "Which of these are valid variable names in Python?", options: [{ id: "a", text: "total" }, { id: "b", text: "2nd" }, { id: "c", text: "_count" }, { id: "d", text: "my-name" }], correct: ["a", "c"], explanation: "Names can't start with a digit or contain a hyphen.", points: 2, sharing: "owner" as const, tags: ["python"] },
      { orgId: org.id, title: "Loop keyword", kind: "short" as const, prompt: "Which keyword starts a loop that runs as long as a condition holds?", accepted: ["while"], explanation: "`while condition:` repeats until the condition is false.", points: 1, sharing: "owner" as const, tags: ["python", "loops"] },
      { orgId: org.id, title: "= and ==", kind: "written" as const, prompt: "In two lines, explain the difference between `=` and `==`.", explanation: "`=` stores a value in a name; `==` compares two values.", points: 3, sharing: "owner" as const, tags: ["python"] },
    ])
    .returning({ id: questions.id })
  const [single, multiple, short, written] = qs.map((q) => q.id) as [string, string, string, string]
  const [quiz] = await db
    .insert(assignments)
    .values({ slug: "greenwood-g10-python-quiz", title: "Quiz: Python basics", description: "Ten minutes, four questions.", opensAt: at(-14, 9), dueAt: at(-10, 18), published: true, orgId: org.id, audience })
    .returning({ id: assignments.id })
  await insertAll(assignmentQuestions, [single, multiple, short, written].map((q, i) => ({ assignmentId: quiz!.id, questionId: q, points: [1, 2, 1, 3][i]!, position: i })))
  await insertAll(quizResponses, kids.filter(() => chance(0.88)).map((k) => {
    const good = random() < 0.7
    return {
      assignmentId: quiz!.id, userId: k.id, updatedAt: at(-int(10, 13), int(10, 17)),
      answers: { [single]: [good ? "a" : "b"], [multiple]: good ? ["a", "c"] : ["a"], [short]: good ? "while" : "for", [written]: good ? "= puts a value into a variable. == checks whether two values are equal." : "They are the same." },
      marks: { [written]: good ? int(2, 3) : int(0, 1) },
    }
  }))

  // ---------- a lab exam, taken in one sitting each
  const [exam] = await db
    .insert(assignments)
    .values({ slug: "greenwood-g10-lab-exam-1", title: "Lab exam 1", description: "One hour in the computer lab. Fullscreen, no notes.", opensAt: at(-6, 10), dueAt: at(-6, 12), published: true, orgId: org.id, audience, exam: { minutes: 60, fullscreen: true, networks: [], startWithin: 15 } })
    .returning({ id: assignments.id })
  const examProblems = library.slice(6, 8)
  await insertAll(assignmentProblems, examProblems.map((p, i) => ({ assignmentId: exam!.id, problemId: p.id, position: i })))
  const sittings: (typeof examSessions.$inferInsert)[] = []
  const events: (typeof examEvents.$inferInsert)[] = []
  const examSubs = []
  for (const k of kids) {
    if (!chance(0.93)) continue
    const start = at(-6, 10, int(0, 12))
    const ends = new Date(start.getTime() + 60 * 60_000)
    const done = chance(0.5) ? new Date(start.getTime() + int(35, 58) * 60_000) : null
    sittings.push({ assignmentId: exam!.id, userId: k.id, startedAt: start, endsAt: ends, finishedAt: done, ip: "10.20.1." + int(10, 90) })
    for (const [i, p] of examProblems.entries()) {
      if (i === 1 && !chance(0.6)) continue
      const t = new Date(start.getTime() + int(10, 45) * 60_000)
      if (chance(0.3)) examSubs.push(wrong(k.id, p.id, new Date(t.getTime() - 300_000)))
      examSubs.push(accepted(k.id, p.id, t))
    }
    if (chance(0.15)) events.push({ assignmentId: exam!.id, userId: k.id, kind: pick(["left_tab", "left_fullscreen", "pasted"]), detail: "", at: new Date(start.getTime() + int(5, 50) * 60_000) })
  }
  await insertAll(examSessions, sittings)
  await insertAll(examEvents, events)
  await insertAll(submissions, examSubs)

  // ---------- a mini project, handed in on GitHub
  const [project] = await db
    .insert(assignments)
    .values({ slug: "greenwood-g10-mini-project", title: "Mini project: number guessing game", description: "Build it in Python, push it to GitHub, hand in the link.", opensAt: at(-25), dueAt: at(10, 18), allowLate: true, latePenaltyPercent: 10, published: true, orgId: org.id, audience })
    .returning({ id: assignments.id })
  const [proj] = await db
    .insert(assignmentProjects)
    .values({ assignmentId: project!.id, title: "Number guessing game", instructions: "The computer picks a number from 1 to 100; the player guesses, and is told **higher** or **lower** each time. Count the guesses.\n\nHand in a public GitHub repository with a README.", points: 20, position: 0 })
    .returning({ id: assignmentProjects.id })
  await insertAll(projectSubmissions, kids.filter(() => chance(0.4)).map((k) => {
    const marked = chance(0.5)
    return { projectId: proj!.id, userId: k.id, repoUrl: `https://github.com/${k.email.split("@")[0]!.replace(/[^a-z0-9]+/g, "-")}/number-guess`, ref: "main", commitSha: hex(20), note: "", submittedAt: at(-int(1, 8), int(15, 21)), late: false, mark: marked ? int(12, 20) : null, feedback: marked ? "Works well. Add a check for input that isn't a number." : "", markedBy: marked ? teacherId : null, markedAt: marked ? at(-1) : null }
  }))

  // ---------- last week's assignment: a rubric, its marks, line comments and peer review
  const first = library[0]!
  const rubric = [{ id: "style", label: "Readable code", points: 5 }, { id: "comments", label: "Comments explain the steps", points: 3 }]
  await db.update(assignmentProblems).set({ rubric }).where(and(eq(assignmentProblems.assignmentId, closed), eq(assignmentProblems.problemId, first.id)))
  const solved = await db
    .select({ id: submissions.id, userId: submissions.userId })
    .from(submissions)
    .where(and(eq(submissions.problemId, first.id), eq(submissions.verdict, "AC"), inArray(submissions.userId, kids.map((k) => k.id)), sql`${submissions.contestId} is null`))
  const authors = [...new Map(solved.map((s) => [s.userId, s])).values()]
  await insertAll(rubricMarks, authors.map((s) => ({ assignmentId: closed, problemId: first.id, userId: s.userId, marks: { style: int(2, 5), comments: int(1, 3) }, graderId: teacherId, updatedAt: at(-5) })))
  await insertAll(submissionComments, authors.slice(0, 15).map((s) => ({ submissionId: s.id, assignmentId: closed, authorId: teacherId, path: "main.py", line: 2, body: pick(["Good. Name the variable for what it holds.", "This works; can you do it without the extra print?", "Nice and short."]), createdAt: at(-5, 16) })))
  await insertAll(feedbackSnippets, ["Name variables for what they hold.", "Add a comment before each step.", "Check the output format: one number per line.", "Nice and short."].map((body) => ({ userId: teacherId, body })))
  await db.update(assignments).set({ peerReview: { reviews: 2, anonymous: true, dueAt: at(3, 18).toISOString() } }).where(eq(assignments.id, closed))
  const ring = shuffle(authors)
  await insertAll(peerReviews, ring.flatMap((me, i) => [1, 2].map((step) => {
    const author = ring[(i + step) % ring.length]!
    const done = chance(0.6)
    return { assignmentId: closed, problemId: first.id, reviewerId: me.userId, authorId: author.userId, submissionId: author.id, scores: done ? { style: int(3, 5), comments: int(1, 3) } : {}, comment: done ? pick(["Easy to follow.", "Works, but the names could be clearer.", "I'd add a comment for the loop."]) : "", lineComments: done && chance(0.4) ? [{ path: "main.py", line: 2, body: "Could this be one line?" }] : [], submittedAt: done ? at(-int(1, 3)) : null, createdAt: at(-6) }
  })))

  // ---------- this week's: an extension, drafts being written, notes
  await insertAll(assignmentExtensions, kids.slice(3, 5).map((k) => ({ assignmentId: open, userId: k.id, dueAt: at(8, 18), problemIds: [], reason: "Unwell for three days (note from parent)", grantedBy: teacherId, createdAt: at(-1) })))
  const writing = library.slice(3, 6)
  const draftRows: (typeof drafts.$inferInsert)[] = []
  const snaps: (typeof draftSnapshots.$inferInsert)[] = []
  const steps = ["n = int(input())\n", "n = int(input())\nfor i in range(n):\n", "n = int(input())\nfor i in range(1, n + 1):\n    print(i)\n"]
  for (const k of kids.slice(0, 24)) {
    const p = pick(writing)
    const upto = int(1, steps.length)
    for (let s = 0; s < upto; s++) snaps.push({ userId: k.id, problemId: p.id, language: "python", files: [{ path: "main.py", content: steps[s]! }], at: at(-1, 16, s * 4) })
    draftRows.push({ userId: k.id, problemId: p.id, language: "python", files: [{ path: "main.py", content: steps[upto - 1]! }], entry: "main.py", updatedAt: at(-1, 16, upto * 4) })
  }
  await insertAll(drafts, draftRows)
  await insertAll(draftSnapshots, snaps)
  await insertAll(problemNotes, kids.slice(0, 10).map((k) => ({ userId: k.id, problemId: first.id, text: pick(["Remember: input() gives text, convert with int().", "Read all numbers with split().", "Edge case: n = 0."]), updatedAt: at(-int(2, 15)) })))

  // ---------- the contest: questions beside the problems, answers, a virtual attempt, ratings
  const [cup] = await db.select({ id: contests.id, startsAt: contests.startsAt }).from(contests).where(eq(contests.slug, "greenwood-g10-coding-cup"))
  await insertAll(contestQuestions, [single, short].map((q, i) => ({ contestId: cup!.id, questionId: q, label: `Q${i + 1}`, points: 100, position: i })))
  const took = await db.select({ userId: contestParticipants.userId }).from(contestParticipants).where(eq(contestParticipants.contestId, cup!.id))
  const answers: (typeof contestAnswers.$inferInsert)[] = []
  for (const t of took) {
    const right = chance(0.75)
    answers.push({ contestId: cup!.id, questionId: single, userId: t.userId, answer: [right ? "a" : "c"], correct: right, answeredAt: new Date(cup!.startsAt.getTime() + int(5, 40) * 60_000) })
    if (chance(0.7)) answers.push({ contestId: cup!.id, questionId: short, userId: t.userId, answer: "while", correct: true, answeredAt: new Date(cup!.startsAt.getTime() + int(40, 80) * 60_000) })
  }
  await insertAll(contestAnswers, answers)
  const sat = new Set(took.map((t) => t.userId))
  const late = kids.find((k) => !sat.has(k.id))
  if (late) await db.insert(contestVirtuals).values({ contestId: cup!.id, userId: late.id, startedAt: at(-2, 17), answers: { [single]: { answer: ["a"], correct: true, answeredAt: at(-2, 17, 20).toISOString() } } })
  // Rated: ranks by problems solved, then the earlier finish.
  const standing = (await db.execute(sql`
    select user_id as id, count(distinct problem_id) filter (where verdict = 'AC') as solved, max(created_at) as last
    from submissions where contest_id = ${cup!.id} group by user_id order by 2 desc, 3 asc`)) as unknown as { id: string; solved: string }[]
  let rank = 0
  let prev = -1
  const people = standing.map((s, i) => {
    if (Number(s.solved) !== prev) rank = i + 1
    prev = Number(s.solved)
    return { id: s.id, rank, rating: INITIAL_RATING, ratedContests: 0 }
  })
  await db.update(contests).set({ rated: true, ratedAt: at(-9) }).where(eq(contests.id, cup!.id))
  await insertAll(ratingChanges, contestRatings(people).map((r) => ({ contestId: cup!.id, userId: r.id, rank: r.rank, before: r.before, after: r.after, createdAt: at(-9) })))

  // ---------- written once: a template, a collection and a study plan
  await db.insert(templates).values({ orgId: org.id, title: "Python basics", description: "Input, output and arithmetic: three problems.", sharing: "owner", published: true, content: { allowLate: false, latePenaltyPercent: 0, holdFeedback: false, exam: null, problems: library.slice(0, 3).map((p) => ({ problemId: p.id, points: 100, rubric: [] })), questions: [] }, createdAt: at(-30) })
  const [col] = await db.insert(collections).values({ orgId: org.id, name: "Grade 10, term 1", description: "Everything used in Grade 10 this term.", createdAt: at(-40) }).returning({ id: collections.id })
  await insertAll(collectionItems, [...library.slice(0, 6).map((p) => ({ itemType: "problem" as const, itemId: p.id })), ...qs.map((q) => ({ itemType: "question" as const, itemId: q.id }))].map((it, i) => ({ collectionId: col!.id, ...it, position: i })))
  const [plan] = await db.insert(problemLists).values({ orgId: org.id, ownerId: teacherId, kind: "study_plan", slug: "greenwood-python-starter", title: "Python starter", description: "Ten problems to warm up before the board practicals.", published: true, createdAt: at(-35) }).returning({ id: problemLists.id })
  await insertAll(problemListItems, library.slice(0, 10).map((p, i) => ({ listId: plan!.id, problemId: p.id, position: i })))
  const [mine] = await db.insert(problemLists).values({ ownerId: kids[0]!.id, kind: "custom", slug: "greenwood-revision-list", title: "Revise before the exam", description: "", published: false, createdAt: at(-8) }).returning({ id: problemLists.id })
  await insertAll(problemListItems, library.slice(2, 5).map((p, i) => ({ listId: mine!.id, problemId: p.id, position: i })))

  // ---------- classes logged in the lab, rated by students
  const seats = (await db.execute(sql`
    select gm.group_id as section, gm.user_id as id from group_members gm join org_groups g on g.id = gm.group_id
    where g.parent_id = ${school.grade10}`)) as unknown as { section: string; id: string }[]
  const sectionOf = new Map(seats.map((x) => [x.id, x.section]))
  const sections = [...new Set(seats.map((x) => x.section))]
  const ratings: (typeof sessionFeedback.$inferInsert)[] = []
  for (const sec of sections) {
    const logged = await db
      .insert(teachingSessions)
      .values([1, 4, 8].map((d) => ({ orgId: org.id, groupId: sec, teacherId, day: day(-d), minutes: 45, note: pick(["Loops with range()", "Lists and indexing", "Reading input with split()"]), kind: "class" as const })))
      .returning({ id: teachingSessions.id })
    for (const s of logged)
      for (const k of kids.filter((x) => sectionOf.get(x.id) === sec && chance(0.4)))
        ratings.push({ sessionId: s.id, userId: k.id, rating: int(3, 5), comment: chance(0.3) ? pick(["Clear examples.", "Bit fast today.", "Liked the lab practice."]) : "" })
  }
  await insertAll(sessionFeedback, ratings)
  console.log(`  school coding lab, more: a quiz, a lab exam (${sittings.length} sittings), a project, peer reviews, ${people.length} ratings`)
}
