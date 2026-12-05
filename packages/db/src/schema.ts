import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"
import type {
  ProblemCode,
  RubricCriterion,
  ExamSettings,
  PeerReviewSettings,
  QuestionKind,
  AttainmentRules,
  NotificationEvent,
  PolicyOverrides,
  SourceFile,
  Verdict,
  Checker,
  Branding,
} from "@workspace/judge"

const id = () => uuid("id").primaryKey().defaultRandom()
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const userRole = pgEnum("user_role", ["student", "teacher", "admin"])
export const problemLevel = pgEnum("problem_level", ["easy", "medium", "hard"])
export const submissionKind = pgEnum("submission_kind", ["run", "submit"])
export const submissionStatus = pgEnum("submission_status", [
  "queued",
  "running",
  "done",
])
export const contestScoring = pgEnum("contest_scoring", ["icpc", "ioi"])

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name"),
  /** Public profile address, /u/<handle>. Generated from the email on first sign-in. */
  handle: text("handle").unique(),
  role: userRole("role").notNull().default("student"),
  disabled: boolean("disabled").notNull().default(false),
  /** Notifications also by email, when the server has SMTP set up. */
  emailNotifications: boolean("email_notifications").notNull().default(true),
  /** Which events' email they chose to get or not; missing ones follow the event's default. */
  notificationPrefs: jsonb("notification_prefs")
    .$type<Partial<Record<NotificationEvent, boolean>>>()
    .notNull()
    .default({}),
  /** A secret for the person's calendar feed (iCal); null until they turn it on. */
  calendarToken: text("calendar_token").unique(),
  /** Sign-in with email and password: scrypt, never the password itself. Null: none set. */
  passwordHash: text("password_hash"),
  /** When they proved the address is theirs (a sign-up link, a reset, or Google). */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  /** Wrong passwords in a row, and until when password sign-in waits after too many. */
  passwordFailures: integer("password_failures").notNull().default(0),
  passwordLockedUntil: timestamp("password_locked_until", {
    withTimezone: true,
  }),
  /** Sessions signed in before this are signed out (a password reset, "sign out everywhere"). */
  sessionsValidAfter: timestamp("sessions_valid_after", { withTimezone: true }),
  /**
   * What the person says about themselves (Account › Profile): a headline, a bio, where
   * they are and their links, plus their phone sealed (lib/sealed.ts).
   */
  profile: jsonb("profile").$type<UserProfile>().notNull().default({}),
  createdAt: createdAt(),
})

export interface UserProfile {
  headline?: string
  bio?: string
  city?: string
  website?: string
  github?: string
  linkedin?: string
  /** Sealed with lib/sealed.ts (purpose "profile"). */
  phone?: string
}

/** A member's details in one organization: set by themselves or by its staff. */
export interface MemberProfile {
  designation?: string
  department?: string
  employeeId?: string
  /** Sealed with lib/sealed.ts (purpose "profile"). */
  phone?: string
  /** When they joined the organization's staff, YYYY-MM-DD. */
  joinedOn?: string
  /** For NIRF and NAAC: the highest qualification, years of experience before joining, and terms. */
  qualification?: "" | "phd" | "pg" | "ug" | "other"
  priorYears?: string
  employment?: "" | "regular" | "contract"
}

/**
 * Single-use links sent by email: confirming a new account's address, and resetting a
 * password. Only a hash of the token is kept, so a database leak gives no working links.
 */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"verify" | "reset">().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("auth_tokens_by_user").on(table.userId, table.kind)]
)

/** A custom platform role: a name and a set of platform permissions. Built-in ones live in code. */
export const platformRoles = pgTable("platform_roles", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
})

/**
 * Platform staff and their role: a built-in one (`systemRole`) or a custom one (`roleId`).
 * People not listed fall back to their account role (admin: Owner, teacher: Content admin).
 */
export const platformStaff = pgTable("platform_staff", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  systemRole: text("system_role"),
  roleId: uuid("role_id").references(() => platformRoles.id, {
    onDelete: "restrict",
  }),
  addedBy: uuid("added_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: createdAt(),
})

/** Overrides of the defaults in packages/judge/src/features.ts. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
})

/** Overrides of the registry in packages/judge/src/languages.ts. */
export const languageConfigs = pgTable("language_configs", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  timeLimitMs: integer("time_limit_ms"),
  memoryLimitMb: integer("memory_limit_mb"),
  updatedAt: updatedAt(),
})

export const units = pgTable("units", {
  id: id(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
})

export const problems = pgTable(
  "problems",
  {
    id: id(),
    /**
     * The problem's address (`/problems/<slug>`) and its id in the API and saved browser
     * progress. Readable, from the title. When it changes, the old one goes into
     * problem_slug_history so links keep working.
     */
    slug: text("slug").notNull().unique(),
    unitId: uuid("unit_id").references(() => units.id, {
      onDelete: "set null",
    }),
    position: integer("position").notNull().default(0),
    title: text("title").notNull(),
    level: problemLevel("level").notNull().default("easy"),
    /** The problem as markdown: statement, input and output format, constraints. */
    description: text("description").notNull().default(""),
    /** The structured form problems were first written in; `description` replaces it. */
    statement: jsonb("statement").$type<(string | string[][])[]>().notNull(),
    inputFormat: jsonb("input_format").$type<string[]>().notNull().default([]),
    outputFormat: jsonb("output_format")
      .$type<string[]>()
      .notNull()
      .default([]),
    constraints: jsonb("constraints").$type<string[]>().notNull().default([]),
    /** The Python reference solution, kept in step with `code.python.solution`. */
    solution: text("solution").notNull().default(""),
    /**
     * Per language: starter code students begin with, the reference solution (same
     * visibility rules as the editorial). Older rows may also hold driver code, which the
     * migrations fold into the starter.
     */
    code: jsonb("code")
      .$type<Record<string, ProblemCode>>()
      .notNull()
      .default({}),
    /** Revealed one at a time, so a stuck student can take as little help as they need. */
    hints: jsonb("hints").$type<string[]>().notNull().default([]),
    /** The explanation behind the solution. Same visibility rules as the solution. */
    editorial: text("editorial").notNull().default(""),
    /** Null means the language default applies. */
    timeLimitMs: integer("time_limit_ms"),
    memoryLimitMb: integer("memory_limit_mb"),
    /**
     * How output is checked (packages/judge/src/checker.ts): built-in comparers such as numbers
     * within a tolerance or lines in any order. Null: exact, as always.
     */
    checker: jsonb("checker").$type<Checker>(),
    /** Null means every enabled language. */
    allowedLanguages: jsonb("allowed_languages").$type<string[] | null>(),
    published: boolean("published").notNull().default(true),
    /**
     * Only the owning organization's members can see and solve it, on the organization's
     * pages. Never in the public library or on public problem pages.
     */
    membersOnly: boolean("members_only").notNull().default(false),
    /**
     * false: written for assignments, exams or contests. Never in the library or on public
     * pages; reachable only through the assignments and contests that use it.
     */
    listed: boolean("listed").notNull().default(true),
    /**
     * Who else may use it: "everyone" (every college; the platform's default), "selected"
     * (the colleges and teachers in content_shares) or "owner" (its owner's staff only).
     */
    sharing: text("sharing").$type<Sharing>().notNull().default("everyone"),
    /** The item it was copied from, when a college copied it to adapt. */
    copiedFrom: uuid("copied_from"),
    /** The organization that wrote it, credited in the library. null: the platform's. */
    orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("problems_unit_position").on(table.unitId, table.position)]
)

export const testCases = pgTable(
  "test_cases",
  {
    id: id(),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    input: text("input").notNull(),
    expected: text("expected").notNull(),
    /** Samples are public. Every other case's input and output stay on the server. */
    isSample: boolean("is_sample").notNull().default(false),
    /** Points toward an IOI-scored contest. */
    points: integer("points").notNull().default(1),
    /**
     * Its group (subtask), or null: a group earns its tests' points only when all of them pass,
     * and its later tests are skipped once one fails (packages/judge/src/test-groups.ts).
     */
    group: text("group_name"),
  },
  (table) => [index("test_cases_problem").on(table.problemId, table.position)]
)

/**
 * Addresses a problem used to have (`/problems/p2` before it became `/problems/integer-operations`).
 * Old links, saved browser progress and API callers still find the problem by them, and the
 * public pages answer them with a permanent redirect. A slug here can't be given to another
 * problem. The problem's current slug is never listed.
 */
export const problemSlugHistory = pgTable(
  "problem_slug_history",
  {
    slug: text("slug").primaryKey(),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("problem_slug_history_problem_idx").on(t.problemId)]
)

export const tags = pgTable("tags", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
})

export const problemTags = pgTable(
  "problem_tags",
  {
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.problemId, table.tagId] }),
    index("problem_tags_tag").on(table.tagId),
  ]
)

/** A student's private notes on a problem. */
export const problemNotes = pgTable(
  "problem_notes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.problemId] })]
)

export const listKind = pgEnum("list_kind", [
  "favorites",
  "custom",
  "study_plan",
])

/**
 * Collections of problems. Each student has one favorites list and any number of their own.
 * Study plans are made by staff and shown to everyone.
 */
export const problemLists = pgTable(
  "problem_lists",
  {
    id: id(),
    ownerId: uuid("owner_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    kind: listKind("kind").notNull().default("custom"),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    published: boolean("published").notNull().default(false),
    /**
     * An organization's own study plan (Manage › Study plans): seen by its members only, and may
     * hold its members-only problems. Null: a person's list, or the platform's study plan.
     */
    orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
      onDelete: "cascade",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index("problem_lists_owner").on(table.ownerId),
    index("problem_lists_org").on(table.orgId),
  ]
)

export const problemListItems = pgTable(
  "problem_list_items",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => problemLists.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.listId, table.problemId] })]
)

/** Scheduled daily challenges. A day with no row gets one picked automatically. */
export const dailyChallenges = pgTable("daily_challenges", {
  day: text("day").primaryKey(),
  /** The day's problem; null on a day of questions alone (see daily_questions). */
  problemId: uuid("problem_id").references(() => problems.id, {
    onDelete: "cascade",
  }),
})

/** A day's questions, in order: several MCQs and short answers beside or instead of the problem. */
export const dailyQuestions = pgTable(
  "daily_questions",
  {
    day: text("day").notNull(),
    questionId: uuid("question_id")
      .notNull()
      .references((): AnyPgColumn => questions.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.day, table.questionId] })]
)

export const notes = pgTable("notes", {
  id: id(),
  /** Null for a notice shown to everyone. */
  problemId: uuid("problem_id").references(() => problems.id, {
    onDelete: "cascade",
  }),
  /** An organization's notice, shown only to its members. */
  orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
    onDelete: "cascade",
  }),
  text: text("text").notNull(),
  /** For an organization's notice: who it's for, like contests and assignments. */
  audience: jsonb("audience").$type<string[][]>().notNull().default([]),
  authorId: uuid("author_id").references((): AnyPgColumn => users.id, {
    onDelete: "set null",
  }),
  createdAt: createdAt(),
})

export const contests = pgTable("contests", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  scoring: contestScoring("scoring").notNull().default("icpc"),
  /** ICPC: minutes added per wrong attempt on a problem later solved. */
  penaltyMinutes: integer("penalty_minutes").notNull().default(20),
  /** Minutes before the end when others' results stop updating. 0 disables. */
  freezeMinutes: integer("freeze_minutes").notNull().default(0),
  /**
   * A placement drive's coding round (features/placements): only that drive's applicants
   * still in at this round may take part, on top of the audience.
   */
  placementDriveId: uuid("placement_drive_id").references((): AnyPgColumn => placementDrives.id, {
    onDelete: "set null",
  }),
  placementRoundId: text("placement_round_id"),
  published: boolean("published").notNull().default(false),
  registrationOpen: boolean("registration_open").notNull().default(true),
  /** null: a platform contest. Otherwise it belongs to this organization. */
  orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
    onDelete: "cascade",
  }),
  /** Who it's for: conditions that must all hold, each any of its groups. Empty: everyone. */
  audience: jsonb("audience").$type<string[][]>().notNull().default([]),
  /** Where its code runs: the server sandbox, or the browser (Python and JavaScript only). */
  execution: text("execution")
    .$type<"server" | "browser">()
    .notNull()
    .default("server"),
  /** Submissions per student per minute; null: the platform's. Never above the platform's. */
  submissionsPerMinute: integer("submissions_per_minute"),
  /**
   * Changes contestants' ratings once it ends (packages/judge/src/rating.ts). New platform
   * contests are rated unless unticked; an organization's only when it ticks it.
   */
  rated: boolean("rated").notNull().default(false),
  /** When its rating changes were applied: once, from the final standings. */
  ratedAt: timestamp("rated_at", { withTimezone: true }),
  createdAt: createdAt(),
  /** For save conflicts: a form saved over a newer version is refused. */
  updatedAt: updatedAt(),
})

/** A set of problems with a due date. Grades are computed from submissions, never stored. */
export const assignments = pgTable("assignments", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  /** Only submissions from this time on count. */
  opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  allowLate: boolean("allow_late").notNull().default(false),
  /** Rubric marks and line comments stay hidden from students until released. */
  holdFeedback: boolean("hold_feedback").notNull().default(false),
  /** A lab exam: one timed sitting per student. Null for ordinary assignments. */
  exam: jsonb("exam").$type<ExamSettings | null>(),
  /** Percent taken off marks earned after the due time. */
  latePenaltyPercent: integer("late_penalty_percent").notNull().default(0),
  published: boolean("published").notNull().default(false),
  orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
    onDelete: "cascade",
  }),
  audience: jsonb("audience").$type<string[][]>().notNull().default([]),
  /**
   * Syllabus topics it covers, each "<class group id>:<topic id>" (`syllabi.topics`; topic ids are
   * only unique within one class's syllabus). They're the class's: template edits keep them.
   */
  topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
  /** Students review each other's work after the due time. Null: no peer review. */
  peerReview: jsonb("peer_review").$type<PeerReviewSettings | null>(),
  /** Made from this template; until it opens, the template's edits reach it. */
  templateId: uuid("template_id").references((): AnyPgColumn => templates.id, {
    onDelete: "set null",
  }),
  /** Where its code runs: the server sandbox, or the browser (Python and JavaScript only). */
  execution: text("execution")
    .$type<"server" | "browser">()
    .notNull()
    .default("server"),
  /** Submissions per student per minute; null: the platform's. Never above the platform's. */
  submissionsPerMinute: integer("submissions_per_minute"),
  createdAt: createdAt(),
  /** For save conflicts: a form saved over a newer version is refused. */
  updatedAt: updatedAt(),
})

export const assignmentProblems = pgTable(
  "assignment_problems",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "restrict" }),
    position: integer("position").notNull().default(0),
    /** Marks from the tests. */
    points: integer("points").notNull().default(100),
    /** Criteria a teacher marks by hand, on top of the tests: "Readable code, 5". */
    rubric: jsonb("rubric").$type<RubricCriterion[]>().notNull().default([]),
    /** Course outcomes this problem assesses (ids in `course_outcomes`). */
    outcomes: jsonb("outcomes").$type<string[]>().notNull().default([]),
  },
  (table) => [primaryKey({ columns: [table.assignmentId, table.problemId] })]
)

/** A teacher's marks for one student on one assignment problem, by rubric criterion id. */
export const rubricMarks = pgTable(
  "rubric_marks",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    marks: jsonb("marks").$type<Record<string, number>>().notNull().default({}),
    graderId: uuid("grader_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.assignmentId, table.problemId, table.userId],
    }),
  ]
)

/** A teacher's comment on one line of a submitted file, given in an assignment. */
export const submissionComments = pgTable(
  "submission_comments",
  {
    id: id(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, {
      onDelete: "set null",
    }),
    path: text("path").notNull(),
    /** 1-based. */
    line: integer("line").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("submission_comments_submission").on(table.submissionId)]
)

/** Comments a teacher saves to reuse: "Use a dictionary here". */
export const feedbackSnippets = pgTable(
  "feedback_snippets",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("feedback_snippets_user").on(table.userId)]
)

export type Assignment = typeof assignments.$inferSelect

export const contestProblems = pgTable(
  "contest_problems",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "restrict" }),
    /** A, B, C… */
    label: text("label").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.contestId, table.problemId] }),
    uniqueIndex("contest_problem_label").on(table.contestId, table.label),
  ]
)

export const contestParticipants = pgTable(
  "contest_participants",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    registeredAt: timestamp("registered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.contestId, table.userId] })]
)

/**
 * Each rated contest's change to each contestant's rating (packages/judge/src/rating.ts). A
 * person's rating is their latest `after`; none means they haven't been rated yet.
 */
export const ratingChanges = pgTable(
  "rating_changes",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
    before: integer("before").notNull(),
    after: integer("after").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.contestId, table.userId] }),
    index("rating_changes_user").on(table.userId, table.createdAt),
  ]
)

/**
 * A contest taken virtually after it ended (packages/judge/src/virtual.ts): once per person, on
 * their own clock, for the contest's length. Their submissions carry no contest (so nothing
 * virtual reaches the official board); the attempt is their submits to its problems made in
 * the window. Answers to the contest's questions are kept here, by question id.
 */
export const contestVirtuals = pgTable(
  "contest_virtuals",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    answers: jsonb("answers")
      .$type<
        Record<
          string,
          { answer: string[] | string; correct: boolean; answeredAt: string }
        >
      >()
      .notNull()
      .default({}),
  },
  (table) => [primaryKey({ columns: [table.contestId, table.userId] })]
)

export interface StoredCaseResult {
  /** Null for a custom-input run. */
  testCaseId: string | null
  isSample: boolean
  verdict: Verdict
  stdout: string
  stderr: string
  wallMs: number
  maxRssKb: number | null
  points: number
  /** Its test group (subtask), if any; its points count only when the whole group passed. */
  group?: string | null
  /** A grouped test's full points, whatever it earned, so the group's worth can be shown. */
  worth?: number
  /** A checker program's share of the points (verdict PC). */
  fraction?: number
  /** What a checker program said about it: for staff, and students only on samples. */
  checkerMessage?: string
  /** Set for Run cases, which aren't in test_cases. */
  label?: string
  input?: string
  expected?: string | null
}

/** One case of a Run. `expected` is filled by the server, only for an unchanged sample. */
export interface RunCase {
  label: string
  input: string
  expected: string | null
}

export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id").references(() => problems.id, {
      onDelete: "set null",
    }),
    contestId: uuid("contest_id").references(() => contests.id, {
      onDelete: "set null",
    }),
    /**
     * Whose judges run it: the organization of the work (an assignment's or contest's, else
     * the problem's); null for the shared pool (personal practice, the platform's work). An
     * organization's work goes only to its own judges while one is online, else to the
     * shared ones (apps/runner/src/queue.ts, claimNext).
     */
    poolOrgId: uuid("pool_org_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    kind: submissionKind("kind").notNull(),
    language: text("language").notNull(),
    entry: text("entry").notNull(),
    files: jsonb("files").$type<SourceFile[]>().notNull(),
    /** What a Run executes. Graded submissions use the problem's test_cases instead. */
    runCases: jsonb("run_cases").$type<RunCase[]>(),
    /** From before Run could take several cases. */
    stdin: text("stdin"),
    timeLimitMs: integer("time_limit_ms").notNull(),
    memoryLimitMb: integer("memory_limit_mb").notNull(),
    /** The problem's checker when it was made, which is all the judge reads. Null: exact. */
    checker: jsonb("checker").$type<Checker>(),

    status: submissionStatus("status").notNull().default("queued"),
    /**
     * Graded in the student's browser (outputs checked on the server) while the server
     * couldn't run it. Judged again in the sandbox once it can, which clears this.
     */
    provisional: boolean("provisional").notNull().default(false),
    /** Times a "System error" was sent back to be judged again (runner housekeeping). */
    rejudges: integer("rejudges").notNull().default(0),
    verdict: text("verdict").$type<Verdict>(),
    score: integer("score"),
    maxScore: integer("max_score"),
    compileOutput: text("compile_output"),
    results: jsonb("results").$type<StoredCaseResult[]>(),
    /** Summaries, so lists never have to read the large results column. */
    runtimeMs: integer("runtime_ms"),
    memoryKb: integer("memory_kb"),
    passedTests: integer("passed_tests"),
    totalTests: integer("total_tests"),

    /** When this job is due: arrival plus a head start by kind. The queue orders by this. */
    queueAt: timestamp("queue_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Queue bookkeeping: a crashed runner's claim expires and the job is retried. */
    attempts: integer("attempts").notNull().default(0),
    lockedBy: text("locked_by"),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),

    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    // Partial, so the queue stays fast however many finished rows pile up.
    index("submissions_queue")
      .on(table.queueAt)
      .where(sql`status = 'queued'`),
    // An organization's judges find their own waiting work first.
    index("submissions_pool_queue")
      .on(table.poolOrgId, table.queueAt)
      .where(sql`status = 'queued'`),
    // Provisional verdicts waiting to be judged again on the server.
    index("submissions_provisional")
      .on(table.createdAt)
      .where(sql`provisional`),
    index("submissions_active_user")
      .on(table.userId)
      .where(sql`status <> 'done'`),
    index("submissions_leases")
      .on(table.lockedUntil)
      .where(sql`status = 'running'`),
    index("submissions_old_runs")
      .on(table.createdAt)
      .where(sql`kind = 'run'`),
    index("submissions_kind_created").on(table.kind, table.createdAt),
    index("submissions_user").on(table.userId, table.createdAt),
    index("submissions_contest").on(table.contestId, table.createdAt),
    index("submissions_user_problem").on(table.userId, table.problemId),
    // Assignment gradebooks read every graded submission for a few problems.
    index("submissions_problem_graded")
      .on(table.problemId, table.createdAt)
      .where(sql`kind = 'submit' and status = 'done'`),
  ]
)

/** Each runner announces itself, so the dashboard can show real capacity. */
export const runners = pgTable("runners", {
  id: text("id").primaryKey(),
  host: text("host").notNull(),
  slots: integer("slots").notNull(),
  /** The organization whose own judge this is (RUNNER_POOL); null for a shared judge. */
  poolOrgId: uuid("pool_org_id").references(() => organizations.id, {
    onDelete: "set null",
  }),
  /** The code it runs: the commit it was set up from (RUNNER_VERSION). */
  version: text("version"),
  /** The machine it runs on, when started from the dashboard (RUNNER_MACHINE: its instance id). */
  machineId: text("machine_id"),
  /**
   * The database login it judges as (`current_user`, written by each heartbeat): `gretlab_judge`,
   * the judges' own limited login (migration 0081), or anything else, which can do far more.
   */
  login: text("login"),
  /** The last heartbeat it had work (or when it started): how long it has been idle. */
  lastBusyAt: timestamp("last_busy_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  busy: integer("busy").notNull().default(0),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
})

/**
 * A problem on Dashboard › Monitoring, followed while it lasts so it's emailed once
 * (packages/judge/src/alerts.ts decides when). At most one open alert per key; a cleared one
 * stays as history.
 */
export const monitoringAlerts = pgTable(
  "monitoring_alerts",
  {
    id: id(),
    /** Which problem: a health problem's key (judges_none, queue_waiting…), machine_failed or cost. */
    key: text("key").notNull(),
    level: text("level").$type<"critical" | "warning">().notNull(),
    text: text("text").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The level it was last emailed at, and when; null while not emailed. */
    notifiedLevel: text("notified_level").$type<"critical" | "warning">(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("monitoring_alerts_open")
      .on(t.key)
      .where(sql`${t.clearedAt} is null`),
    index("monitoring_alerts_recent").on(t.firstSeenAt),
  ]
)

/**
 * A judge machine started from the dashboard (Dashboard › Judges): its AWS instance, the pool it
 * serves (an organization's, or null for shared), and where it is in its life. The website moves
 * it through requested → launching; the machine itself reports installing → ready (or failed,
 * deploy/judge-machine-boot.sh); Stop asks for draining, the judge answers drained once its work
 * is done (apps/runner), and the website then ends it (stopping → stopped).
 */
export const judgeMachines = pgTable(
  "judge_machines",
  {
    id: id(),
    instanceId: text("instance_id").unique(),
    poolOrgId: uuid("pool_org_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    size: text("size").notNull(),
    stage: text("stage")
      .$type<
        | "requested"
        | "launching"
        | "installing"
        | "ready"
        | "draining"
        | "drained"
        | "stopping"
        | "stopped"
        | "failed"
      >()
      .notNull()
      .default("requested"),
    /** Why it failed, or what it's waiting for. */
    note: text("note").notNull().default(""),
    requestedBy: uuid("requested_by").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The machine this one replaces with newer code: drained once this one is ready. */
    replacesId: uuid("replaces_id").references(
      (): AnyPgColumn => judgeMachines.id,
      {
        onDelete: "set null",
      }
    ),
    /** Started by automatic scaling, which may end it when idle (never one a person started). */
    auto: boolean("auto").notNull().default(false),
    /** Update asked for: a replacement is started for it, one machine at a time. */
    updateWanted: boolean("update_wanted").notNull().default(false),
    updateRequestedBy: uuid("update_requested_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    stageAt: timestamp("stage_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("judge_machines_stage").on(table.stage)]
)

/* ---------- organizations ---------- */

/** The kinds (packages/judge/src/kinds): a new kind adds its key here, in the same order. */
export const orgType = pgEnum("org_type", [
  "school",
  "college",
  "university",
  "coaching",
  "cohort",
  "company",
  "community",
  "other",
])
/** open: anyone joins at once. approval: requests wait for a person. invite: links only. */
export const joinPolicy = pgEnum("join_policy", ["open", "approval", "invite"])
export const membershipStatus = pgEnum("membership_status", [
  "active",
  "pending",
])

/** A college, company or community. People keep one account and join several. */
export const organizations = pgTable("organizations", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  type: orgType("type").notNull().default("college"),
  description: text("description").notNull().default(""),
  website: text("website"),
  /** Shown in the public directory. Private ones are reached by invite only. */
  listed: boolean("listed").notNull().default(true),
  joinPolicy: joinPolicy("join_policy").notNull().default("approval"),
  /** People with these email domains join without waiting for approval. */
  emailDomains: jsonb("email_domains").$type<string[]>().notNull().default([]),
  /** What each level of groups is called, top first: ["Branch", "Batch"] or ["Team"]. */
  groupLevels: jsonb("group_levels")
    .$type<string[]>()
    .notNull()
    .default(["Group"]),
  active: boolean("active").notNull().default(true),
  /** "pending": signed up on the site and waiting for a platform admin's approval. */
  signupStatus: text("signup_status"),
  /** Languages allowed in its contests and members-only problems; null for all enabled. */
  languages: jsonb("languages").$type<string[] | null>(),
  /** false blocks pasting code in its contests (a deterrent, not a guarantee). */
  allowPaste: boolean("allow_paste").notNull().default(true),
  /** How course outcome attainment is judged; null for the defaults (60%; 50/60/70). */
  attainment: jsonb("attainment").$type<AttainmentRules | null>(),
  /**
   * Which notifications this organization allows, within what the platform allows: only
   * what it changed (packages/judge/src/notifications.ts).
   */
  notifications: jsonb("notifications")
    .$type<PolicyOverrides>()
    .notNull()
    .default({}),
  /**
   * Optional modules switched on or off for this organization, over its type's defaults
   * (packages/judge/src/org-types.ts). Only what was chosen is stored.
   */
  modules: jsonb("modules")
    .$type<Record<string, boolean>>()
    .notNull()
    .default({}),
  /** Each module's own settings, by module key (e.g. timetable: { days }). */
  /**
   * Fees: the receipt prefix, the GSTIN on receipts, and the institution's own Razorpay keys
   * (secrets sealed, purpose "fees"). Money paid online goes to the institution.
   */
  feeSettings: jsonb("fee_settings")
    .$type<{
      prefix?: string
      gstin?: string
      razorpay?: { keyId: string; keySecret: string; webhookSecret: string }
    }>()
    .notNull()
    .default({}),
  /**
   * Text messages: off, GretLab's Twilio account, or the institution's own (its keys, the
   * token sealed, purpose "messaging"), and its wording per event (`templates`).
   */
  messaging: jsonb("messaging")
    .$type<{
      mode?: "off" | "platform" | "own"
      own?: { sid: string; authToken: string; smsFrom: string; whatsappFrom: string }
      templates?: Record<string, { sms: string; contentSid: string }>
    }>()
    .notNull()
    .default({}),
  moduleSettings: jsonb("module_settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  /**
   * Module levels the platform set for this organization alone (Admin › Organizations),
   * over its kind's policy: off, optional or on from the start. Only what was set is stored.
   */
  platformModules: jsonb("platform_modules")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  /**
   * The features its plan holds (packages/judge/src/billing.ts): a module or feature not in
   * it is off. Null: no plan limits (organizations from before billing, custom deals).
   */
  planFeatures: jsonb("plan_features").$type<string[] | null>(),
  /** Where its code runs, within the platform's settings (packages/judge/src/execution.ts). */
  execution: jsonb("execution")
    .$type<{ server?: boolean; browserGrading?: boolean }>()
    .notNull()
    .default({}),
  /**
   * Time and memory limits for its own work, by language (packages/judge/src/limits.ts):
   * over the platform's defaults, under its ceiling; a problem's own limit still wins.
   */
  limits: jsonb("limits")
    .$type<Record<string, { timeLimitMs?: number; memoryLimitMb?: number }>>()
    .notNull()
    .default({}),
  /**
   * Two-factor sign-in it requires of its people (features/auth/two-factor.ts): off, staff
   * (anyone holding a role that grants something here) or everyone. Only adds to the platform's.
   */
  requireTwoFactor: text("require_2fa")
    .$type<"off" | "staff" | "everyone">()
    .notNull()
    .default("off"),
  /**
   * Its logo (an upload) and brand colour, worn on its pages, certificates and PDFs in place of
   * GretLab's orange (packages/judge/src/branding.ts, apps/web/features/orgs/branding.ts).
   */
  branding: jsonb("branding").$type<Branding>().notNull().default({}),
  /** The week (its Monday, YYYY-MM-DD) of the last weekly summary sent, so each goes once. */
  digestWeek: text("digest_week"),
  createdAt: createdAt(),
})

/**
 * The platform's decisions for a kind of organization (Admin › Organization kinds): for
 * each module the kind can support, off, optional or on by default. Kinds with no row use
 * their own defaults (packages/judge/src/kinds).
 */
export const orgKindPolicies = pgTable("org_kind_policies", {
  kind: orgType("kind").primaryKey(),
  modules: jsonb("modules")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  /** The kind's suggested roles as the platform set them; null: the default list in code. */
  roleTemplates: jsonb("role_templates").$type<unknown[]>(),
  updatedBy: uuid("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
})

/** Branches, batches, teams or cohorts: a tree inside one organization. */
export const orgGroups = pgTable(
  "org_groups",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** For kinds whose groups run between dates (a cohort): YYYY-MM-DD, inclusive. */
    startsOn: text("starts_on"),
    endsOn: text("ends_on"),
    /** For kinds with a lead per group (a pod's mentor), not per academic year. */
    leadId: uuid("lead_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** For kinds with open groups (a community): members join and leave it themselves. */
    open: boolean("open").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [index("org_groups_org").on(table.orgId, table.parentId)]
)

export const orgMembers = pgTable(
  "org_members",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: membershipStatus("status").notNull().default("active"),
    /** The member agreed that the organization may see their practice progress. */
    shareProgress: boolean("share_progress").notNull().default(false),
    /** How they got in: open, domain, invite, approval, created, import. */
    joinedVia: text("joined_via").notNull(),
    /** Their details here: designation, department, staff number, phone (sealed). */
    profile: jsonb("profile").$type<MemberProfile>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    index("org_members_user").on(table.userId),
  ]
)

export const groupMembers = pgTable(
  "group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.userId] }),
    index("group_members_user").on(table.userId),
  ]
)

/** A named bundle of permissions from packages/judge/src/permissions.ts. */
export const orgRoles = pgTable(
  "org_roles",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** owner, admin, teacher or member for the built-in roles; null for custom ones. */
    systemKey: text("system_key"),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    /** The suggested role it was made from (packages/judge/src/role-templates.ts), if any. */
    templateKey: text("template_key"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("org_roles_name").on(table.orgId, table.name)]
)

/** A role given to a member, across the organization or limited to one group. */
export const roleAssignments = pgTable(
  "role_assignments",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => orgRoles.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "cascade",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("role_assignments_user").on(table.userId, table.orgId)]
)

/**
 * A parent (or guardian) of a student in an organization (Parent accounts module). A parent
 * isn't a member: this link alone lets them follow that one student, read only.
 */
export const guardians = pgTable(
  "guardians",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Mother, Father, Guardian, or whatever the school writes; may be empty. */
    relation: text("relation").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("guardians_link").on(
      table.orgId,
      table.parentId,
      table.studentId
    ),
    index("guardians_parent").on(table.parentId),
    index("guardians_student").on(table.orgId, table.studentId),
  ]
)

/** A title in an organization's library (Library module), with how many copies it owns. */
export const libraryBooks = pgTable(
  "library_books",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    author: text("author").notNull().default(""),
    isbn: text("isbn").notNull().default(""),
    category: text("category").notNull().default(""),
    /** Where it's kept, e.g. "Shelf B3". */
    shelf: text("shelf").notNull().default(""),
    copies: integer("copies").notNull().default(1),
    createdAt: createdAt(),
  },
  (table) => [index("library_books_org").on(table.orgId, table.title)]
)

/* ---------- Universities and affiliated colleges (packages/judge/src/university.ts) ---------- */

/**
 * A college's affiliation to a university: asked for by the college, approved with a college
 * code or refused by the university, and ended. At most one asked-for or active per college;
 * a code is unique within its university.
 */
export const orgAffiliations = pgTable(
  "org_affiliations",
  {
    id: id(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    collegeId: uuid("college_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** requested, active, refused, withdrawn or ended. */
    status: text("status")
      .$type<"requested" | "active" | "refused" | "withdrawn" | "ended">()
      .notNull()
      .default("requested"),
    /** The college's code at the university ("1RV"), given when approved. */
    collegeCode: text("college_code"),
    /** What the college wrote when asking, or the university when deciding. */
    note: text("note").notNull().default(""),
    requestedBy: uuid("requested_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedBy: uuid("decided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    requestedAt: createdAt(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("org_affiliations_one_live")
      .on(table.collegeId)
      .where(sql`status in ('requested', 'active')`),
    uniqueIndex("org_affiliations_code")
      .on(table.universityId, table.collegeCode)
      .where(sql`status = 'active'`),
    index("org_affiliations_university").on(table.universityId, table.status),
  ]
)

/**
 * A university's common syllabus: the courses of one program (a university group) in one
 * semester, each one of the university's own subjects (code, name, credits), with how it's
 * marked: internal marks by the college, external by the university, and the pass marks.
 */
export const syllabusCourses = pgTable(
  "syllabus_courses",
  {
    id: id(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    semester: integer("semester").notNull(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    internalMax: integer("internal_max").notNull(),
    externalMax: integer("external_max").notNull(),
    passExternal: integer("pass_external").notNull(),
    passTotal: integer("pass_total").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("syllabus_courses_unique").on(table.programId, table.semester, table.subjectId),
    index("syllabus_courses_university").on(table.universityId),
  ]
)

/**
 * A college's class that follows a university program's semester: it takes that semester's
 * courses, as the college's own subjects linked to the university's (subjects.source_subject_id).
 */
export const classPrograms = pgTable(
  "class_programs",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    semester: integer("semester").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("class_programs_group").on(table.groupId),
    index("class_programs_program").on(table.programId, table.semester),
  ]
)

/**
 * A student registered with their college's university for a program and an admission year.
 * The college asks; the university approves (numbering it: college code, year, sequence) or
 * rejects. One waiting or approved registration per student per university.
 */
export const universityRegistrations = pgTable(
  "university_registrations",
  {
    id: id(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    collegeId: uuid("college_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    admissionYear: integer("admission_year").notNull(),
    status: text("status").$type<"requested" | "approved" | "rejected" | "cancelled">().notNull().default("requested"),
    /** The university's number for the student, once approved. */
    regNo: text("reg_no"),
    note: text("note").notNull().default(""),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("university_registrations_live")
      .on(table.universityId, table.studentId)
      .where(sql`${table.status} in ('requested', 'approved')`),
    uniqueIndex("university_registrations_number")
      .on(table.universityId, table.regNo)
      .where(sql`${table.regNo} is not null`),
    index("university_registrations_college").on(table.collegeId, table.status),
  ]
)

/** The next registration sequence per university, college code and admission year. */
export const universityRegCounters = pgTable(
  "university_reg_counters",
  {
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    collegeCode: text("college_code").notNull(),
    admissionYear: integer("admission_year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.universityId, table.collegeCode, table.admissionYear] })]
)

/**
 * A university's end-semester exam for one program and semester ("December 2026"). It reaches
 * every affiliated college's class following that semester; colleges enter internal marks
 * until the university closes them, the university enters external marks, then publishes.
 */
export const universityExams = pgTable(
  "university_exams",
  {
    id: id(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    semester: integer("semester").notNull(),
    name: text("name").notNull(),
    /** "YYYY-MM-DD", optional. */
    startsOn: text("starts_on"),
    endsOn: text("ends_on"),
    internalClosedAt: timestamp("internal_closed_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("university_exams_name").on(
      table.programId,
      table.semester,
      sql`lower(${table.name})`
    ),
    index("university_exams_university").on(table.universityId),
  ]
)

/** One student's marks in one course of a university exam. */
export const universityMarks = pgTable(
  "university_marks",
  {
    examId: uuid("exam_id")
      .notNull()
      .references(() => universityExams.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The college that entered the internal marks. */
    collegeId: uuid("college_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    internal: doublePrecision("internal"),
    external: doublePrecision("external"),
    absent: boolean("absent").notNull().default(false),
    internalBy: uuid("internal_by").references(() => users.id, { onDelete: "set null" }),
    externalBy: uuid("external_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.examId, table.subjectId, table.studentId] }),
    index("university_marks_student").on(table.studentId),
  ]
)

/* ---------- Fees (the finance module; rules in packages/judge/src/fees.ts) ---------- */

/** What fees are for: tuition, exam, hostel… An optional GST rate is included in its amounts. */
export const feeHeads = pgTable(
  "fee_heads",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    gstRate: integer("gst_rate").notNull().default(0),
    /** everyone, hostel (residents only) or transport (riders only). */
    appliesTo: text("applies_to")
      .$type<"everyone" | "hostel" | "transport">()
      .notNull()
      .default("everyone"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("fee_heads_name").on(table.orgId, sql`lower(name)`)]
)

/** A year's fees for chosen classes: instalments, each a due day and an amount per head. */
export const feePlans = pgTable(
  "fee_plans",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The classes it's for (group ids; a group covers the groups inside it). */
    audience: uuid("audience").array().notNull().default(sql`'{}'::uuid[]`),
    instalments: jsonb("instalments")
      .$type<
        {
          id: string
          label: string
          dueOn: string
          lines: { headId: string; amount: number }[]
          fine: { amount: number; graceDays: number } | null
        }[]
      >()
      .notNull()
      .default([]),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("fee_plans_org_year").on(table.orgId, table.yearId)]
)

/** A scholarship or concession for one student on one plan: off a head, or the whole plan. */
export const feeConcessions = pgTable(
  "fee_concessions",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => feePlans.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    headId: uuid("head_id").references(() => feeHeads.id, {
      onDelete: "cascade",
    }),
    percent: integer("percent"),
    amount: integer("amount"),
    /** merit, scholarship, sibling, staff_ward or other. */
    reason: text("reason").notNull(),
    note: text("note").notNull().default(""),
    givenBy: uuid("given_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index("fee_concessions_student").on(table.planId, table.studentId),
  ]
)

/**
 * A payment towards a student's fees: at the counter (cash, cheque, DD, UPI, transfer) or
 * online through the institution's own Razorpay. Paid ones carry a receipt number, numbered
 * per financial year, and what the receipt said (sealed), so reprints match.
 */
export const feePayments = pgTable(
  "fee_payments",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      // "no action" (checked at the end of the statement): a plan or student with payments
      // can't be deleted on its own, but deleting the organization takes them all together.
      .references(() => feePlans.id, { onDelete: "no action" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "no action" }),
    amount: integer("amount").notNull(),
    /** cash, cheque, dd, upi, transfer or online. */
    mode: text("mode").notNull(),
    /** A cheque or DD number and bank, a UPI or transfer reference. */
    reference: text("reference").notNull().default(""),
    allocation: jsonb("allocation")
      .$type<{ instalmentId: string; headId: string; amount: number }[]>()
      .notNull()
      .default([]),
    /** created (an online order not yet paid), paid, cancelled or abandoned. */
    status: text("status").notNull().default("created"),
    cancelReason: text("cancel_reason"),
    receiptNo: text("receipt_no"),
    receipt: text("receipt"),
    razorpayOrderId: text("razorpay_order_id"),
    razorpayPaymentId: text("razorpay_payment_id"),
    collectedBy: uuid("collected_by").references(() => users.id, {
      onDelete: "set null",
    }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("fee_payments_student").on(table.orgId, table.studentId),
    index("fee_payments_paid").on(table.orgId, table.paidAt),
    uniqueIndex("fee_payments_receipt").on(table.orgId, table.receiptNo),
    uniqueIndex("fee_payments_order").on(table.razorpayOrderId),
  ]
)

/** The last receipt number per organization and financial year, taken under a row lock. */
export const feeReceiptCounters = pgTable(
  "fee_receipt_counters",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    financialYear: text("financial_year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.financialYear] })]
)

/** Reminders sent, once per student, instalment and step (soon, due, late-1…). */
export const feeRemindersSent = pgTable(
  "fee_reminders_sent",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => feePlans.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    instalmentId: text("instalment_id").notNull(),
    step: text("step").notNull(),
    sentAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.planId, table.studentId, table.instalmentId, table.step],
    }),
  ]
)

/** A book lent to a member. Days are "YYYY-MM-DD" in the site's time zone. */
export const libraryLoans = pgTable(
  "library_loans",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    bookId: uuid("book_id")
      .notNull()
      .references(() => libraryBooks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    issuedOn: text("issued_on").notNull(),
    dueOn: text("due_on").notNull(),
    returnedOn: text("returned_on"),
    /** out, returned or lost. */
    status: text("status").notNull().default("out"),
    issuedBy: uuid("issued_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index("library_loans_org").on(table.orgId, table.status),
    index("library_loans_user").on(table.userId),
    index("library_loans_book").on(table.bookId, table.status),
  ]
)

/** A bus (or van) route of an organization (Transport module). */
export const transportRoutes = pgTable(
  "transport_routes",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The vehicle's number or registration. */
    vehicle: text("vehicle").notNull().default(""),
    driver: text("driver").notNull().default(""),
    driverPhone: text("driver_phone").notNull().default(""),
    /** Seats; null when not limited. */
    capacity: integer("capacity"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("transport_routes_name").on(table.orgId, table.name)]
)

/** A stop on a route, in order, with its morning pick-up and afternoon drop-off times. */
export const transportStops = pgTable(
  "transport_stops",
  {
    id: id(),
    routeId: uuid("route_id")
      .notNull()
      .references(() => transportRoutes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    /** "HH:MM", or "" when not set. */
    pickup: text("pickup").notNull().default(""),
    drop: text("drop").notNull().default(""),
  },
  (table) => [index("transport_stops_route").on(table.routeId, table.position)]
)

/** Who rides which route, from which stop. One route per person per organization. */
export const transportRiders = pgTable(
  "transport_riders",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    routeId: uuid("route_id")
      .notNull()
      .references(() => transportRoutes.id, { onDelete: "cascade" }),
    stopId: uuid("stop_id")
      .notNull()
      .references(() => transportStops.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    index("transport_riders_route").on(table.routeId),
  ]
)

/** A hostel of an organization (Hostel module). */
export const hostels = pgTable(
  "hostels",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Who it's for, as the school says it: "Boys", "Girls", "Staff"; may be empty. */
    forWhom: text("for_whom").notNull().default(""),
    warden: text("warden").notNull().default(""),
    wardenPhone: text("warden_phone").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("hostels_name").on(table.orgId, table.name)]
)

export const hostelRooms = pgTable(
  "hostel_rooms",
  {
    id: id(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    floor: text("floor").notNull().default(""),
  },
  (table) => [uniqueIndex("hostel_rooms_name").on(table.hostelId, table.name)]
)

/** A bed in a room, lettered A, B, C... */
export const hostelBeds = pgTable(
  "hostel_beds",
  {
    id: id(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => hostelRooms.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
  },
  (table) => [uniqueIndex("hostel_beds_label").on(table.roomId, table.label)]
)

/** Who sleeps in which bed. One bed per person per organization, one person per bed. */
export const hostelResidents = pgTable(
  "hostel_residents",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bedId: uuid("bed_id")
      .notNull()
      .references(() => hostelBeds.id, { onDelete: "cascade" }),
    since: text("since").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    uniqueIndex("hostel_residents_bed").on(table.bedId),
  ]
)

/**
 * A passkey (WebAuthn): Face ID, Touch ID, Windows Hello, Android or a security key. It signs its
 * owner in on its own (with user verification) and passes the second step (features/auth/passkeys.ts).
 */
export const passkeys = pgTable(
  "passkeys",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The credential's id, base64url, as the browser reports it. */
    credentialId: text("credential_id").notNull().unique(),
    /** Its COSE public key, base64url. */
    publicKey: text("public_key").notNull(),
    /** The signature counter, to notice a cloned authenticator. */
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>().notNull().default([]),
    /** Synced across the owner's devices (iCloud Keychain, Google Password Manager). */
    backedUp: boolean("backed_up").notNull().default(false),
    /** The owner's name for it ("MacBook", "Security key"). */
    name: text("name").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [index("passkeys_user").on(table.userId)]
)

/** A WebAuthn challenge in flight: used once, within five minutes. */
export const webauthnChallenges = pgTable("webauthn_challenges", {
  id: id(),
  /** Null for signing in, before anyone is known. */
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  challenge: text("challenge").notNull(),
  purpose: text("purpose").$type<"register" | "sign_in" | "step">().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
})

/**
 * A person's second sign-in step (apps/web/features/auth/two-factor.ts): an authenticator
 * app (its secret encrypted with the auth secret), codes by email, or both, and one-time
 * backup codes, hashed. While the app is being set up, its new secret and codes wait in
 * the pending columns.
 */
/**
 * A person's mobile number for SMS and WhatsApp, which they add and verify themselves, and
 * the channels they opted in to. The number is sealed; `phone_hash` (SHA-256 of the E.164
 * number) finds it when someone replies STOP. A code being confirmed lives here too.
 */
/**
 * SMS and WhatsApp waiting to be sent, sent, or given up on, as the email outbox is: written
 * in the notification's transaction, sent after the response and by the cron. The number is
 * sealed. `account` is whose Twilio sends it; GretLab's counts toward the monthly allowance.
 */
/** A company that recruits at an organization (the placement cell's own list). */
export const placementCompanies = pgTable(
  "placement_companies",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    website: text("website").notNull().default(""),
    sector: text("sector").notNull().default(""),
    /** The recruiter's name, email and phone: the placement office's only. */
    contact: text("contact").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("placement_companies_name").on(table.orgId, sql`lower(${table.name})`)]
)

export interface PlacementRound {
  id: string
  name: string
  kind: "contest" | "recorded"
  /** A contest round: the contest made for it, and its cut-off (a score and/or the top N). */
  contestId?: string | null
  minScore?: number | null
  top?: number | null
}

/** A company's drive: who may apply, what it pays, and its rounds. */
export const placementDrives = pgTable(
  "placement_drives",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => placementCompanies.id),
    title: text("title").notNull(),
    role: text("role").notNull().default(""),
    kind: text("kind").$type<"full_time" | "internship">().notNull().default("full_time"),
    /** Lakh a year (CTC). */
    ctc: doublePrecision("ctc").notNull().default(0),
    /** An internship's stipend a month, in rupees. */
    stipend: integer("stipend"),
    location: text("location").notNull().default(""),
    description: text("description").notNull().default(""),
    opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
    /** Classes (groups) it's for; none: everyone eligible otherwise. */
    audience: jsonb("audience").$type<string[]>().notNull().default([]),
    passingYear: integer("passing_year"),
    minCgpa: doublePrecision("min_cgpa"),
    maxBacklogs: integer("max_backlogs"),
    rounds: jsonb("rounds").$type<PlacementRound[]>().notNull().default([]),
    status: text("status").$type<"draft" | "open" | "closed" | "completed">().notNull().default("draft"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("placement_drives_org").on(table.orgId, table.status)]
)

/** A student's application to a drive, the round it's in, and each round's result. */
export const placementApplications = pgTable(
  "placement_applications",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    driveId: uuid("drive_id")
      .notNull()
      .references(() => placementDrives.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<"in_process" | "not_selected" | "selected" | "offered" | "accepted" | "declined" | "withdrawn">()
      .notNull()
      .default("in_process"),
    round: integer("round").notNull().default(0),
    /** By round id: cleared or not, and a contest round's score. */
    results: jsonb("results")
      .$type<Record<string, { passed: boolean; score?: number | null }>>()
      .notNull()
      .default({}),
    /** The offer, once made: lakh a year (or the stipend), the day, a note. */
    offerCtc: doublePrecision("offer_ctc"),
    offeredOn: text("offered_on"),
    offerNote: text("offer_note").notNull().default(""),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("placement_applications_once").on(table.driveId, table.studentId),
    index("placement_applications_student").on(table.orgId, table.studentId),
  ]
)

/** A student's placement profile at an organization: résumé, skills, opting out, a CGPA set by hand. */
export const placementProfiles = pgTable(
  "placement_profiles",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    resumeUrl: text("resume_url").notNull().default(""),
    skills: text("skills").notNull().default(""),
    note: text("note").notNull().default(""),
    optedOut: boolean("opted_out").notNull().default(false),
    /** Set by the placement office when the system has no CGPA for the student. */
    cgpaOverride: doublePrecision("cgpa_override"),
    passingYear: integer("passing_year"),
    /** After graduating: higher studies, self-employed, or "" (neither, or not known). */
    progression: text("progression").$type<"" | "higher_studies" | "self_employed">().notNull().default(""),
    progressionNote: text("progression_note").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.userId] })]
)

export const messageOutbox = pgTable(
  "message_outbox",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    channel: text("channel").$type<"sms" | "whatsapp">().notNull(),
    account: text("account").$type<"platform" | "org">().notNull(),
    /** The number, sealed (purpose "phone"). */
    to: text("to").notNull(),
    body: text("body").notNull().default(""),
    contentSid: text("content_sid").notNull().default(""),
    variables: jsonb("variables").$type<Record<string, string>>().notNull().default({}),
    /** SMS segments (a WhatsApp message counts 1): what the allowance counts. */
    units: integer("units").notNull().default(1),
    status: text("status")
      .$type<"queued" | "sending" | "sent" | "delivered" | "failed" | "skipped">()
      .notNull()
      .default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    providerSid: text("provider_sid"),
    errorCode: integer("error_code"),
    error: text("error"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => [
    index("message_outbox_due").on(table.status, table.nextAttemptAt),
    index("message_outbox_org_month").on(table.orgId, table.account, table.createdAt),
    index("message_outbox_sid").on(table.providerSid),
  ]
)

export const messageNumbers = pgTable(
  "message_numbers",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The verified number, sealed (lib/sealed.ts, purpose "phone"). */
    phone: text("phone"),
    phoneHash: text("phone_hash"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    smsOn: boolean("sms_on").notNull().default(false),
    whatsappOn: boolean("whatsapp_on").notNull().default(false),
    /** When they last turned a channel on: their consent. */
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    /** A number waiting for its code, sealed. */
    pendingPhone: text("pending_phone"),
    codeHash: text("code_hash"),
    codeExpires: timestamp("code_expires", { withTimezone: true }),
    codeTries: integer("code_tries").notNull().default(0),
    codeSentAt: timestamp("code_sent_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("message_numbers_hash").on(table.phoneHash)]
)

export const twoFactor = pgTable("two_factor", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secret: text("secret"),
  /** When it was turned on; a session must have passed the second step since. */
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  /** The last 30-second step accepted, so a code can't be used twice. */
  lastStep: integer("last_step"),
  backupCodes: jsonb("backup_codes").$type<string[]>().notNull().default([]),
  pendingSecret: text("pending_secret"),
  pendingBackupCodes: jsonb("pending_backup_codes")
    .$type<string[]>()
    .notNull()
    .default([]),
  failures: integer("failures").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  /** Codes by email: on or off, and the one code waiting to be typed (hashed). */
  emailOn: boolean("email_on").notNull().default(false),
  /** At least one passkey (passkeys) is a way through the second step. */
  passkeyOn: boolean("passkey_on").notNull().default(false),
  emailCode: text("email_code"),
  emailCodeExpires: timestamp("email_code_expires", { withTimezone: true }),
  emailCodeTries: integer("email_code_tries").notNull().default(0),
  emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
  emailSends: integer("email_sends").notNull().default(0),
  emailWindowStart: timestamp("email_window_start", { withTimezone: true }),
  /** Raised to forget every browser trusted for 30 days. */
  trustVersion: integer("trust_version").notNull().default(0),
  updatedAt: updatedAt(),
})

/** A school year of an organization (Student records module); one at most is current. */
export const academicYears = pgTable(
  "academic_years",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "YYYY-MM-DD". */
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("academic_years_name").on(table.orgId, table.name),
    uniqueIndex("academic_years_current")
      .on(table.orgId)
      .where(sql`${table.isCurrent}`),
  ]
)

/**
 * A student's record in an organization: admission number and details. Phone, date of
 * birth and address are sealed (apps/web/lib/sealed.ts). The person is a user, possibly
 * one who never signs in (packages/judge/src/records.ts, noLoginEmail).
 */
export const studentRecords = pgTable(
  "student_records",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    admissionNo: text("admission_no").notNull(),
    gender: text("gender").notNull().default(""),
    birthDate: text("birth_date"),
    phone: text("phone"),
    address: text("address"),
    admittedOn: text("admitted_on").notNull(),
    /**
     * For NIRF and NAAC totals (packages/judge/src/accreditation.ts): general, ews, obc, sc, st or
     * "" (not given), and the home state (or "Outside India"). Plain so totals count in SQL; shown
     * only to those who may see student records, and never logged by value.
     */
    category: text("category").notNull().default(""),
    homeState: text("home_state").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    uniqueIndex("student_records_admission").on(table.orgId, table.admissionNo),
  ]
)

/**
 * A group the IQAC counts as a program for NIRF and NAAC (usually a college's department or a
 * university's program): its level and how many years it takes.
 */
export const accreditationPrograms = pgTable(
  "accreditation_programs",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .primaryKey()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    level: text("level").$type<"ug" | "pg" | "diploma" | "phd">().notNull(),
    durationYears: integer("duration_years").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("accreditation_programs_org").on(table.orgId)]
)

/**
 * A salary structure (packages/judge/src/payroll.ts): named components, each an earning or a
 * deduction, fixed or a percent of Basic, and what it counts toward.
 */
export const salaryStructures = pgTable(
  "salary_structures",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    components: jsonb("components").$type<Record<string, unknown>[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("salary_structures_org").on(table.orgId)]
)

/**
 * A staff member's pay: their structure and amounts, from a day; their tax regime (and, under the
 * old one, the year's declared deductions); PAN, bank account, UAN and ESI number sealed
 * (lib/sealed.ts, purpose "payroll").
 */
export const staffPay = pgTable(
  "staff_pay",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    structureId: uuid("structure_id")
      .notNull()
      .references(() => salaryStructures.id),
    amounts: jsonb("amounts").$type<Record<string, number>>().notNull().default({}),
    regime: text("regime").$type<"new" | "old">().notNull().default("new"),
    declared: integer("declared").notNull().default(0),
    gender: text("gender").notNull().default(""),
    /** Sealed: PAN, bank account number, UAN, ESI number. The IFSC is plain. */
    pan: text("pan"),
    account: text("account"),
    ifsc: text("ifsc").notNull().default(""),
    uan: text("uan"),
    esiNumber: text("esi_number"),
    /**
     * Taxable pay and TDS from earlier in a financial year, before payroll here (months paid
     * outside GretLab, or a previous employer's, as declared): counted toward that year's tax only.
     */
    priorFy: text("prior_fy").notNull().default(""),
    priorTaxable: integer("prior_taxable").notNull().default(0),
    priorTds: integer("prior_tds").notNull().default(0),
    fromDate: text("from_date").notNull(),
    active: boolean("active").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.userId] })]
)

/** A month's payroll: prepared by one person, approved (and locked) by another. */
export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** "2026-04". */
    month: text("month").notNull(),
    status: text("status").$type<"preparing" | "prepared" | "approved">().notNull().default("preparing"),
    preparedBy: uuid("prepared_by").references(() => users.id, { onDelete: "set null" }),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** Gross, deductions, net and employer contributions, once prepared. */
    totals: jsonb("totals").$type<Record<string, number>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("payroll_runs_month").on(table.orgId, table.month)]
)

/** One staff member's line in a month: what they earned, what was deducted, what they're paid. */
export const payrollLines = pgTable(
  "payroll_lines",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => payrollRuns.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    payableDays: doublePrecision("payable_days").notNull(),
    unpaidDays: doublePrecision("unpaid_days").notNull().default(0),
    gross: integer("gross").notNull(),
    deductions: integer("deductions").notNull(),
    net: integer("net").notNull(),
    tds: integer("tds").notNull().default(0),
    /** Each earning, deduction and employer contribution by name, and how it was worked out. */
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    /** Hand changes kept across re-preparing: { name, type, amount, reason }. */
    adjustments: jsonb("adjustments").$type<Record<string, unknown>[]>().notNull().default([]),
  },
  (table) => [
    primaryKey({ columns: [table.runId, table.userId] }),
    index("payroll_lines_user").on(table.userId),
  ]
)

/**
 * A research record (packages/judge/src/research.ts): a publication, patent, funded project,
 * consultancy or PhD scholar a faculty member entered, verified by the research cell before it
 * counts. A kind's own fields are in `details` (checked by apps/web/features/research/schemas.ts).
 */
export const researchOutputs = pgTable(
  "research_outputs",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<"journal" | "conference" | "book" | "chapter" | "patent" | "project" | "consultancy" | "phd">()
      .notNull(),
    title: text("title").notNull(),
    year: integer("year"),
    /** Bare and lower case (normalizeDoi); one record per DOI per organization. */
    doi: text("doi"),
    venue: text("venue").notNull().default(""),
    issn: text("issn").notNull().default(""),
    isbn: text("isbn").notNull().default(""),
    /** scopus, wos, ugc_care. */
    indexed: jsonb("indexed").$type<string[]>().notNull().default([]),
    /** Authors as published, in-house or not (the in-house ones are in research_authors too). */
    authors: jsonb("authors").$type<string[]>().notNull().default([]),
    citations: integer("citations"),
    citationsAt: timestamp("citations_at", { withTimezone: true }),
    /** A kind's own fields: a patent's status, a project's agency and money by financial year… */
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    evidence: text("evidence").notNull().default(""),
    status: text("status").$type<"submitted" | "verified" | "returned">().notNull().default("submitted"),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("research_outputs_org").on(table.orgId, table.status, table.kind),
    uniqueIndex("research_outputs_doi")
      .on(table.orgId, table.doi)
      .where(sql`${table.doi} is not null`),
  ]
)

/** The organization's own people on a research record (author, inventor, PI, guide), in order. */
export const researchAuthors = pgTable(
  "research_authors",
  {
    outputId: uuid("output_id")
      .notNull()
      .references(() => researchOutputs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.outputId, table.userId] }),
    index("research_authors_user").on(table.userId),
  ]
)

/** A program's sanctioned intake in one academic year. */
export const programIntakes = pgTable(
  "program_intakes",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => accreditationPrograms.groupId, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    sanctioned: integer("sanctioned").notNull(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.yearId] })]
)

/**
 * Where a student sits in one academic year: a group (section), a roll number, a status.
 * One per student per year. The current year's active ones are the students' places
 * (group_members), kept in step by apps/web/features/records/server.ts.
 */
export const enrolments = pgTable(
  "enrolments",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "set null",
    }),
    rollNo: integer("roll_no"),
    /** active, transferred, graduated or withdrawn. */
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("enrolments_year_user").on(table.yearId, table.userId),
    index("enrolments_group").on(table.groupId),
  ]
)

/** A link or code that lets people join, optionally into a group and with a role. */
export const orgInvites = pgTable(
  "org_invites",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    label: text("label").notNull().default(""),
    roleId: uuid("role_id").references(() => orgRoles.id, {
      onDelete: "set null",
    }),
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "set null",
    }),
    /** Only this person may use it, when set. */
    email: text("email"),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("org_invites_org").on(table.orgId)]
)

/** Who changed what. Written in the same transaction as the change. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    /** The action's area ("role" for role.update), for filtering. */
    category: text("category").notNull().default(""),
    summary: text("summary").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    /** Who it was, as they were then ("Name <email>"), kept if the account goes. */
    actorLabel: text("actor_label").notNull().default(""),
    /** Where the request came from, when it came through the API. */
    ip: text("ip"),
    userAgent: text("user_agent"),
    /** Platform staff acting inside an organization they aren't a member of. */
    support: boolean("support").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_log_org").on(table.orgId, table.createdAt),
    index("audit_log_org_category").on(
      table.orgId,
      table.category,
      table.createdAt
    ),
    index("audit_log_org_actor").on(
      table.orgId,
      table.actorId,
      table.createdAt
    ),
  ]
)

/** The topics a group is taught, in order, with an optional date each should be done by. */
export const syllabi = pgTable("syllabi", {
  groupId: uuid("group_id")
    .primaryKey()
    .references(() => orgGroups.id, { onDelete: "cascade" }),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  topics: jsonb("topics")
    .$type<{ id: string; title: string; plannedFor: string | null }[]>()
    .notNull()
    .default([]),
  updatedAt: updatedAt(),
})

/** One class taught: when, to which group, how long, and which syllabus topics it covered. */
export const teachingSessions = pgTable(
  "teaching_sessions",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The day it was taught, YYYY-MM-DD in the organization's sense of a day. */
    day: text("day").notNull(),
    minutes: integer("minutes").notNull(),
    topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
    note: text("note").notNull().default(""),
    /**
     * "class": a class taught (minutes, topics), from the teaching log. "register": an
     * attendance register only (Attendance module), no minutes or topics. Teaching views
     * read only classes; attendance reads both.
     */
    kind: text("kind").$type<"class" | "register">().notNull().default("class"),
    /** A register's period or subject ("Period 3", "Physics"); "" for a whole-day register. */
    period: text("period").notNull().default(""),
    /** The course a register is for (colleges' course-wise attendance); null for none. */
    subjectId: uuid("subject_id").references((): AnyPgColumn => subjects.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    // One register per group, day, period and course.
    uniqueIndex("attendance_register_unique")
      .on(
        table.groupId,
        table.day,
        table.period,
        sql`coalesce(${table.subjectId}, '00000000-0000-0000-0000-000000000000'::uuid)`
      )
      .where(sql`${table.kind} = 'register'`),
    index("teaching_sessions_subject").on(table.subjectId, table.day),
    index("teaching_sessions_group").on(table.groupId, table.day),
    index("teaching_sessions_teacher").on(table.teacherId, table.day),
  ]
)

/** The subjects an organization teaches (Subjects module): Mathematics, Physics, English. */
export const subjects = pgTable(
  "subjects",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** A short code ("MATH"); "" for none. */
    code: text("code").notNull().default(""),
    description: text("description").notNull().default(""),
    /** Credits, where the kind grades by credits (a college course: 3, 4, 1.5). */
    credits: doublePrecision("credits"),
    /**
     * A college's copy of its university's course (the common syllabus): code, name and
     * credits follow the university's and the college can't change them.
     */
    sourceSubjectId: uuid("source_subject_id").references((): AnyPgColumn => subjects.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("subjects_source")
      .on(table.orgId, table.sourceSubjectId)
      .where(sql`${table.sourceSubjectId} is not null`),
    uniqueIndex("subjects_name").on(table.orgId, sql`lower(${table.name})`),
    uniqueIndex("subjects_code")
      .on(table.orgId, sql`lower(${table.code})`)
      .where(sql`${table.code} <> ''`),
  ]
)

/** A subject taught in a class (a group), and by whom. */
export const classSubjects = pgTable(
  "class_subjects",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("class_subjects_unique").on(table.groupId, table.subjectId),
    index("class_subjects_org").on(table.orgId),
  ]
)

/**
 * A term within an academic year: a semester in a college, a term in a school. Exams
 * belong to one; credit-graded kinds work out an SGPA per term and a CGPA across them.
 */
export const academicTerms = pgTable(
  "academic_terms",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "YYYY-MM-DD", optional. */
    startsOn: text("starts_on"),
    endsOn: text("ends_on"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("academic_terms_name").on(
      table.yearId,
      sql`lower(${table.name})`
    ),
    index("academic_terms_org").on(table.orgId),
  ]
)

/**
 * An exam in an academic year (Exams module): "Unit test 1", "Half-yearly". `weight`
 * says how much it counts toward the year's result (0: it doesn't). Results are seen by
 * students and parents only once published, and marks are locked while they are.
 */
export const termExams = pgTable(
  "term_exams",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "YYYY-MM-DD", optional. */
    startsOn: text("starts_on"),
    endsOn: text("ends_on"),
    weight: integer("weight").notNull().default(0),
    /** The term (semester) it's part of, if the organization uses terms. */
    termId: uuid("term_id").references(() => academicTerms.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("term_exams_name").on(table.yearId, sql`lower(${table.name})`),
    index("term_exams_org").on(table.orgId),
  ]
)

/** One subject of one exam in one class (a section): its full and pass marks. */
export const examPapers = pgTable(
  "exam_papers",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    examId: uuid("exam_id")
      .notNull()
      .references(() => termExams.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    maxMarks: integer("max_marks").notNull(),
    passMarks: doublePrecision("pass_marks").notNull(),
    /** "YYYY-MM-DD", optional. */
    heldOn: text("held_on"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("exam_papers_unique").on(
      table.examId,
      table.groupId,
      table.subjectId
    ),
    index("exam_papers_group").on(table.groupId),
  ]
)

/**
 * A key another system uses to call this organization's API, acting as the person who made
 * it but limited to the permissions chosen for it. Only a hash of its secret is kept.
 */
export const orgApiKeys = pgTable(
  "org_api_keys",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The visible start of the key (glk_<prefix>_…), to find it and to show which it is. */
    prefix: text("prefix").notNull(),
    /** sha256 of the whole key, hex. */
    hash: text("hash").notNull(),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("org_api_keys_prefix").on(table.prefix)]
)

/** An address told, with a signed POST, when something it asked for happens in an organization. */
export const orgWebhooks = pgTable(
  "org_webhooks",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    /** The signing secret (needed to sign, so kept as is; shown to its maker once). */
    secret: text("secret").notNull(),
    /** Event patterns: "leave.decide", "member.*", or "*" for everything. */
    events: jsonb("events").$type<string[]>().notNull().default(["*"]),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("org_webhooks_org").on(table.orgId)]
)

/** One event on its way to one webhook: tried at once, then again with backoff until it lands. */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: id(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => orgWebhooks.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: ["pending", "sent", "failed"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    responseStatus: integer("response_status"),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (table) => [
    index("webhook_deliveries_due").on(table.status, table.nextAttemptAt),
    index("webhook_deliveries_hook").on(table.webhookId, table.createdAt),
  ]
)

/**
 * A day or run of days an organization is closed (Diwali break, a national holiday): on
 * everyone's calendar, and no register is expected on it.
 */
export const orgHolidays = pgTable(
  "org_holidays",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "YYYY-MM-DD", first day closed. */
    startsOn: text("starts_on").notNull(),
    /** "YYYY-MM-DD", last day closed (the same day for one day). */
    endsOn: text("ends_on").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("org_holidays_org_day").on(table.orgId, table.startsOn)]
)

/**
 * How often one network address (or organization) did something limited, per fixed window
 * (packages/judge/src/rate-limits.ts): `key` is "action:subject". One row per key and window,
 * counted up in one statement; rows older than a day are deleted by the cron.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    n: integer("n").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.windowStart] }),
    index("rate_limits_window").on(table.windowStart),
  ]
)

/**
 * A request from the landing page's contact form: someone at a college, cohort program or
 * school asking about GretLab. Emailed to the organizations contact and listed on
 * Dashboard › Landing page for follow-up. `ip` only limits how often one address can send.
 */
export const enquiries = pgTable(
  "enquiries",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    organization: text("organization").notNull(),
    /** college, cohort, school or other. */
    kind: text("kind").notNull(),
    /** Roughly how many learners: "under 100", "100–500", "500–2,000", "over 2,000". */
    learners: text("learners").notNull(),
    message: text("message").notNull().default(""),
    /** new or handled. */
    status: text("status").notNull().default("new"),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    handledBy: uuid("handled_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (table) => [
    index("enquiries_created").on(table.createdAt),
    index("enquiries_ip").on(table.ip, table.createdAt),
  ]
)

/** An institution that runs on GretLab, named on the landing page (only real ones, added by staff). */
export const landingPartners = pgTable("landing_partners", {
  id: id(),
  name: text("name").notNull(),
  /** college, cohort, school or other: shown beside the name. */
  kind: text("kind").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
})

/** A quote from someone who uses GretLab, shown on the landing page (only real ones, with permission). */
export const landingTestimonials = pgTable("landing_testimonials", {
  id: id(),
  quote: text("quote").notNull(),
  name: text("name").notNull(),
  /** Their role, such as "Head of CSE". */
  role: text("role").notNull(),
  institution: text("institution").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
})

/** A student's marks in a paper (halves allowed), or that they missed it. */
export const examMarks = pgTable(
  "exam_marks",
  {
    paperId: uuid("paper_id")
      .notNull()
      .references(() => examPapers.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    marks: doublePrecision("marks"),
    absent: boolean("absent").notNull().default(false),
    enteredBy: uuid("entered_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.paperId, table.userId] }),
    index("exam_marks_user").on(table.userId),
  ]
)

/** Each section's class teacher for a year (Student records): they write report card remarks. */
export const classTeachers = pgTable(
  "class_teachers",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    yearId: uuid("year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.yearId, table.groupId] }),
    index("class_teachers_teacher").on(table.teacherId),
  ]
)

/**
 * A report card remark: the class teacher's for a student in an exam (no paper), or a
 * subject teacher's on one paper.
 */
export const reportRemarks = pgTable(
  "report_remarks",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    examId: uuid("exam_id")
      .notNull()
      .references(() => termExams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    paperId: uuid("paper_id").references(() => examPapers.id, {
      onDelete: "cascade",
    }),
    text: text("text").notNull(),
    writtenBy: uuid("written_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("report_remarks_overall")
      .on(table.examId, table.userId)
      .where(sql`${table.paperId} is null`),
    uniqueIndex("report_remarks_paper")
      .on(table.paperId, table.userId)
      .where(sql`${table.paperId} is not null`),
    index("report_remarks_user").on(table.userId),
  ]
)

/**
 * A request for leave (Leave module): a student's (asked by them or a parent) or a staff
 * member's. `days` counts school days when asked; `type` is a student reason or a staff
 * leave type key (module settings).
 */
export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Who is away. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** student or staff. */
    kind: text("kind").notNull(),
    type: text("type").notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    halfDay: boolean("half_day").notNull().default(false),
    days: doublePrecision("days").notNull(),
    reason: text("reason").notNull().default(""),
    /** pending, approved, rejected or cancelled. */
    status: text("status").notNull().default("pending"),
    requestedBy: uuid("requested_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedBy: uuid("decided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [
    index("leave_requests_org").on(table.orgId, table.status),
    index("leave_requests_user").on(table.userId, table.startsOn),
  ]
)

/** A staff member's attendance on a day (Staff attendance module). */
export const staffAttendance = pgTable(
  "staff_attendance",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "YYYY-MM-DD" in the site's timezone. */
    day: text("day").notNull(),
    /** present, late, half_day, absent or on_leave. */
    status: text("status").notNull(),
    /** "HH:MM", when they arrived, if known. */
    checkIn: text("check_in"),
    note: text("note").notNull().default(""),
    /** Who marked it; themselves for a self check-in. */
    markedBy: uuid("marked_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId, table.day] }),
    index("staff_attendance_day").on(table.orgId, table.day),
  ]
)

/**
 * An application for admission (Admissions module), made by a signed-in applicant (a
 * parent, or the student themselves) for a grade in an academic year. Birth date, phone
 * and address are sealed (apps/web/lib/sealed.ts). Admitting creates the student
 * (`student_id`) through Student records.
 */
export const admissionApplications = pgTable(
  "admission_applications",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** "APP-2026-0001", unique per organization. */
    number: text("number").notNull(),
    yearId: uuid("year_id").references(() => academicYears.id, {
      onDelete: "set null",
    }),
    gradeId: uuid("grade_id").references(() => orgGroups.id, {
      onDelete: "set null",
    }),
    applicantId: uuid("applicant_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studentName: text("student_name").notNull(),
    birthDate: text("birth_date").notNull(),
    gender: text("gender").notNull().default(""),
    previousSchool: text("previous_school").notNull().default(""),
    parentName: text("parent_name").notNull(),
    /** mother, father, guardian, or self when the student applies. */
    relation: text("relation").notNull().default(""),
    phone: text("phone").notNull(),
    address: text("address"),
    notes: text("notes").notNull().default(""),
    /** submitted, reviewing, waitlisted, rejected, admitted or withdrawn. */
    status: text("status").notNull().default("submitted"),
    /** What the school tells the applicant with its last decision. */
    message: text("message").notNull().default(""),
    studentId: uuid("student_id").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedBy: uuid("decided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("admission_applications_number").on(table.orgId, table.number),
    index("admission_applications_status").on(table.orgId, table.status),
    index("admission_applications_applicant").on(table.applicantId),
  ]
)

/**
 * A transfer certificate issued to a student leaving (Student records). What it says is
 * kept as issued (`details`, sealed JSON: name, birth date, parents, class…), so a reprint
 * matches the original even after the record changes.
 */
export const transferCertificates = pgTable(
  "transfer_certificates",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "TC-2026-0001", unique per organization. */
    number: text("number").notNull(),
    issuedOn: text("issued_on").notNull(),
    leavingDate: text("leaving_date").notNull(),
    reason: text("reason").notNull().default(""),
    conduct: text("conduct").notNull().default(""),
    remarks: text("remarks").notNull().default(""),
    details: text("details").notNull(),
    issuedBy: uuid("issued_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("transfer_certificates_number").on(table.orgId, table.number),
    index("transfer_certificates_user").on(table.userId),
  ]
)

/** The organization's daily periods, in order (Timetable module). */
export const timetablePeriods = pgTable(
  "timetable_periods",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "09:00", 24-hour. */
    starts: text("starts").notNull(),
    ends: text("ends").notNull(),
    /** A break (lunch, recess): shown in the grid, never scheduled. */
    isBreak: boolean("is_break").notNull().default(false),
    position: integer("position").notNull(),
  },
  (table) => [index("timetable_periods_org").on(table.orgId, table.position)]
)

/** One cell of a class's week: on this day, in this period, this class subject. */
export const timetableSlots = pgTable(
  "timetable_slots",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    /** 1 = Monday ... 7 = Sunday. */
    day: integer("day").notNull(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => timetablePeriods.id, { onDelete: "cascade" }),
    classSubjectId: uuid("class_subject_id")
      .notNull()
      .references(() => classSubjects.id, { onDelete: "cascade" }),
    room: text("room").notNull().default(""),
  },
  (table) => [
    uniqueIndex("timetable_slot_unique").on(
      table.groupId,
      table.day,
      table.periodId
    ),
    index("timetable_slots_org").on(table.orgId),
  ]
)

/**
 * A feedback round (features/feedback; rules packages/judge/src/feedback.ts): students of its
 * classes rate each teacher of their subjects between two dates, on its questions.
 */
export const feedbackRounds = pgTable(
  "feedback_rounds",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** The classes it's for; their students and the groups inside them answer. */
    groupIds: jsonb("group_ids").$type<string[]>().notNull().default([]),
    /** Only these subjects' teachers are rated; empty: every subject. */
    subjectIds: jsonb("subject_ids").$type<string[]>().notNull().default([]),
    questions: jsonb("questions")
      .$type<{ id: string; kind: "rating" | "comment"; text: string }[]>()
      .notNull(),
    opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("feedback_rounds_org").on(table.orgId, table.closesAt)]
)

/**
 * One student's answers about one teacher of one subject in one class. Who answered is kept only so
 * each answers once and the bell knows who hasn't; it's never shown, and results appear only from
 * MIN_RESPONSES answers.
 */
export const feedbackResponses = pgTable(
  "feedback_responses",
  {
    roundId: uuid("round_id")
      .notNull()
      .references(() => feedbackRounds.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    classSubjectId: uuid("class_subject_id")
      .notNull()
      .references(() => classSubjects.id, { onDelete: "cascade" }),
    /** The teacher as it was when answered (a subject can change teacher). */
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    answers: jsonb("answers").$type<Record<string, number | string>>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.roundId, table.studentId, table.classSubjectId] }),
    index("feedback_responses_teacher").on(table.roundId, table.teacherId),
  ]
)

/** A student's rating of a class they were in. Teachers see averages and comments, not names. */
export const sessionFeedback = pgTable(
  "session_feedback",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => teachingSessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.userId] })]
)

/** Who was at a logged class. A student with no row wasn't marked either way. */
export const attendance = pgTable(
  "attendance",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => teachingSessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Counted as there: present or late. Kept in step with `status`. */
    present: boolean("present").notNull(),
    /** present, absent, late, or excused (left out of percentages). */
    status: text("status")
      .$type<"present" | "absent" | "late" | "excused">()
      .notNull()
      .default("present"),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.userId] }),
    index("attendance_user").on(table.userId),
  ]
)

/**
 * A student's code on a problem in one language, saved as they type, so it follows them to
 * any computer. Teachers who can see the student's graded work for an assignment can also
 * see this, live.
 */
export const drafts = pgTable(
  "drafts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    files: jsonb("files").$type<SourceFile[]>().notNull(),
    entry: text("entry").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.problemId, table.language] }),
    index("drafts_problem").on(table.problemId),
  ]
)

/** The draft as it changed, every few seconds while typing: replayed to see how code was written. */
export const draftSnapshots = pgTable(
  "draft_snapshots",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    files: jsonb("files").$type<SourceFile[]>().notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("draft_snapshots_by").on(table.userId, table.problemId, table.at),
  ]
)

/**
 * A quiz question, kept in a bank like problems: written or imported once, used in any
 * assignment, exam, contest or daily challenge. Rules: packages/judge/src/quiz.ts.
 */
export const questions = pgTable(
  "questions",
  {
    id: id(),
    /** Its owner: an organization, or null for the platform. */
    orgId: uuid("org_id").references((): AnyPgColumn => organizations.id, {
      onDelete: "cascade",
    }),
    /** A short name for lists and pickers. */
    title: text("title").notNull(),
    kind: text("kind").$type<QuestionKind>().notNull(),
    /** Markdown. */
    prompt: text("prompt").notNull(),
    options: jsonb("options")
      .$type<{ id: string; text: string }[]>()
      .notNull()
      .default([]),
    /** Choice questions: the right option ids. Never sent to students before results. */
    correct: jsonb("correct").$type<string[]>().notNull().default([]),
    /** Short answers that mark themselves right. */
    accepted: jsonb("accepted").$type<string[]>().notNull().default([]),
    /** Shown with the right answer once results are out. Markdown. */
    explanation: text("explanation").notNull().default(""),
    /** Suggested points; each assignment or contest sets its own. */
    points: integer("points").notNull().default(1),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    /** Ready to use; drafts only for their writers. */
    published: boolean("published").notNull().default(true),
    /** As on problems: everyone, selected or owner. */
    sharing: text("sharing").$type<Sharing>().notNull().default("everyone"),
    copiedFrom: uuid("copied_from"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("questions_by_org").on(table.orgId)]
)

/** `affiliates`: a university's own item, for the colleges affiliated to it (features/library/sharing.ts). */
export type Sharing = "everyone" | "selected" | "owner" | "affiliates"

/** The colleges and teachers an item shared with "selected" reaches. */
export const contentShares = pgTable(
  "content_shares",
  {
    id: id(),
    itemType: text("item_type")
      .$type<"problem" | "question" | "course" | "template">()
      .notNull(),
    itemId: uuid("item_id").notNull(),
    /** A college (all its staff)… */
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    /** …or one teacher. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("content_shares_by_item").on(table.itemType, table.itemId)]
)

/** A named folder of library items, for an owner (the platform or a college). */
export const collections = pgTable(
  "collections",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [index("collections_by_org").on(table.orgId)]
)

/** What a collection holds. An item can be in several collections. */
export const collectionItems = pgTable(
  "collection_items",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    itemType: text("item_type").$type<"problem" | "question">().notNull(),
    itemId: uuid("item_id").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.collectionId, table.itemType, table.itemId] }),
  ]
)

/** A bank question in an assignment or exam, with its points there. */
export const assignmentQuestions = pgTable(
  "assignment_questions",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "restrict" }),
    points: integer("points").notNull().default(1),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.assignmentId, table.questionId] })]
)

/** One student's answers to an assignment's questions, and any marks a teacher gave. */
export const quizResponses = pgTable(
  "quiz_responses",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Question id → chosen option ids, or text. */
    answers: jsonb("answers")
      .$type<Record<string, string[] | string>>()
      .notNull()
      .default({}),
    /** Question id → a teacher's mark, replacing the automatic one. */
    marks: jsonb("marks").$type<Record<string, number>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.assignmentId, table.userId] })]
)

/** A bank question in a contest: marked automatically, answered once. */
export const contestQuestions = pgTable(
  "contest_questions",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "restrict" }),
    /** Q1, Q2… beside the problems' A, B. */
    label: text("label").notNull(),
    points: integer("points").notNull().default(1),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.contestId, table.questionId] })]
)

/** A contestant's one answer to a contest question. */
export const contestAnswers = pgTable(
  "contest_answers",
  {
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<string[] | string>().notNull(),
    correct: boolean("correct").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.contestId, table.questionId, table.userId] }),
  ]
)

/** A student's one answer to each of a day's questions. */
export const dailyAnswers = pgTable(
  "daily_answers",
  {
    day: text("day").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<string[] | string>().notNull(),
    correct: boolean("correct").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.day, table.userId, table.questionId] }),
  ]
)

/**
 * A later due date for one student: for the whole assignment, or only some of its
 * problems (reopening them after feedback is how resubmission works).
 */
export const assignmentExtensions = pgTable(
  "assignment_extensions",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    /** Problem ids it covers; empty for the whole assignment. */
    problemIds: jsonb("problem_ids").$type<string[]>().notNull().default([]),
    reason: text("reason").notNull().default(""),
    grantedBy: uuid("granted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.assignmentId, table.userId] })]
)

/**
 * Things that happened for someone: new work, feedback released, an extension, a class
 * notice. Reminders that depend on time (due tomorrow) are worked out when read instead.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** Where it leads, a path on this site. */
    href: text("href").notNull().default(""),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("notifications_by_user").on(table.userId, table.createdAt)]
)

/**
 * Email waiting to go out (a transactional outbox). notify() adds rows in the same
 * transaction as the notifications, and drainOutbox() (apps/web/features/notifications)
 * sends them in batches with retries, so a slow or failing mail server never loses mail or
 * slows the action that caused it. Sent rows are deleted after a week.
 */
export const emailStatus = pgEnum("email_status", [
  "queued",
  "sending",
  "sent",
  "failed",
])

/**
 * An email's words, kept once for every outbox row that sends them: a notice to a whole year
 * is one row here and one small row per address, not thousands of copies of the same HTML.
 * Deleted once no outbox row points at it (features/notifications/outbox.ts, tidy).
 */
export const emailContents = pgTable("email_contents", {
  id: id(),
  subject: text("subject").notNull(),
  text: text("body").notNull(),
  html: text("html"),
  createdAt: createdAt(),
})

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    to: text("to_address").notNull(),
    /** Shared words (email_contents); this row's subject and body are then empty. */
    contentId: uuid("content_id").references(() => emailContents.id, {
      onDelete: "cascade",
    }),
    subject: text("subject").notNull(),
    text: text("body").notNull(),
    /** The branded HTML version (features/emails); null for plain-text-only email. */
    html: text("html"),
    status: emailStatus("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** When a worker took it; a send still "sending" long after was cut off. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Sign-in codes and security notices: sent ahead of everything else. */
    urgent: boolean("urgent").notNull().default(false),
    /** Not worth sending after this (a code that has expired); dropped instead. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("email_outbox_due").on(table.status, table.nextAttemptAt),
    index("email_outbox_urgent").on(
      table.status,
      table.urgent,
      table.nextAttemptAt
    ),
    index("email_outbox_content").on(table.contentId),
  ]
)

/** What a program's graduates should be able to do (PO1..PO12, PSOs): one list per organization. */
export const programOutcomes = pgTable(
  "program_outcomes",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [index("program_outcomes_by_org").on(table.orgId, table.position)]
)

/** What a course (a group someone teaches) sets out to teach, and the POs it supports. */
export const courseOutcomes = pgTable(
  "course_outcomes",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
    /** Program outcome id → strength 1 (low), 2 (medium) or 3 (high). */
    mapping: jsonb("mapping")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
  },
  (table) => [
    index("course_outcomes_by_group").on(table.groupId, table.position),
  ]
)

/** A student's one sitting of a lab exam. */
export const examSessions = pgTable(
  "exam_sessions",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The time limit or the due time, fixed when it started. */
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** Set when the student finishes early. */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Where it was started from. */
    ip: text("ip"),
  },
  (table) => [
    primaryKey({ columns: [table.assignmentId, table.userId] }),
    // Every Run and Submit asks whether the student is sitting an exam.
    index("exam_sessions_by_user").on(table.userId, table.endsAt),
  ]
)

/** Things the browser noticed during a sitting: leaving the tab or fullscreen, pasting. */
export const examEvents = pgTable(
  "exam_events",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    detail: text("detail").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("exam_events_by").on(table.assignmentId, table.userId, table.at),
  ]
)

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" })

/**
 * Images in problem statements, editorials and notices. Kept in Postgres so every web
 * replica serves them without shared storage. Content-addressed: the same image uploaded
 * twice is stored once.
 */
export const uploads = pgTable(
  "uploads",
  {
    id: id(),
    /** SHA-256 of the bytes. */
    hash: text("hash").notNull().unique(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    /** The bytes while they're kept here; null once they're in R2 (`key`, apps/web/lib/storage). */
    data: bytea("data"),
    /** Where the bytes are: `db` (above) or `r2` (the public bucket, under `key`). */
    storedIn: text("stored_in").$type<"db" | "r2">().notNull().default("db"),
    key: text("key"),
    uploadedBy: uuid("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("uploads_by").on(table.uploadedBy, table.createdAt)]
)

/**
 * Who has an uploaded image in their library (features/uploads): one row per person per image,
 * so the same image uploaded by two people is stored once (uploads.hash) and listed for both.
 * Removing it from a library removes this row only; the image stays, since statements use it.
 */
export const uploadUses = pgTable(
  "upload_uses",
  {
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => uploads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The file's name when it was uploaded, to find it again. */
    name: text("name").notNull().default(""),
    createdAt: createdAt(),
    /** Last uploaded or picked: the library lists the most recent first. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.uploadId, table.userId] }),
    index("upload_uses_by").on(table.userId, table.lastUsedAt),
  ]
)

/**
 * Refer and earn (packages/judge/src/referrals.ts, features/referrals): codes, who each
 * organization was referred by, and what each paid plan earned its referrer.
 */
export const referralCodes = pgTable(
  "referral_codes",
  {
    code: text("code").primaryKey(),
    /** personal: anyone's own link; creator: a sponsored creator's; campaign: a coupon. */
    kind: text("kind").$type<"personal" | "creator" | "campaign">().notNull(),
    /** Who earns from it; null for a campaign coupon, which earns nobody. */
    ownerId: uuid("owner_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The referrer's share, and the window in months; null: the settings'. */
    percent: integer("percent"),
    months: integer("months"),
    /** Percent off for the organization, in the same window. */
    discountPercent: integer("discount_percent").notNull().default(0),
    /** Who may type it at checkout: new, existing, inactive (none: everyone). */
    forOrgs: text("for_orgs")
      .array()
      .$type<("new" | "existing" | "inactive")[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Typed at checkout, whether it adds to a referral discount (or replaces it). */
    combines: boolean("combines").notNull().default(false),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validTo: timestamp("valid_to", { withTimezone: true }),
    maxUses: integer("max_uses"),
    /** Organizations attributed to it. */
    uses: integer("uses").notNull().default(0),
    active: boolean("active").notNull().default(true),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("referral_codes_personal")
      .on(table.ownerId)
      .where(sql`kind = 'personal'`),
  ]
)

export const orgReferrals = pgTable("org_referrals", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  code: text("code")
    .notNull()
    .references(() => referralCodes.code),
  referrerId: uuid("referrer_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: createdAt(),
  /** Its first paid payment: the window of earning and discount starts here. */
  firstPaidAt: timestamp("first_paid_at", { withTimezone: true }),
})

export const referralEarnings = pgTable(
  "referral_earnings",
  {
    id: id(),
    paymentId: uuid("payment_id")
      .notNull()
      .unique()
      .references(() => payments.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    referrerId: uuid("referrer_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Rupees, the share of the payment before GST. */
    amount: integer("amount").notNull(),
    percent: integer("percent").notNull(),
    status: text("status").$type<"owed" | "paid" | "void">().notNull().default("owed"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidBy: uuid("paid_by").references(() => users.id, { onDelete: "set null" }),
    payoutNote: text("payout_note").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [index("referral_earnings_by").on(table.referrerId, table.createdAt)]
)

export type Organization = typeof organizations.$inferSelect
export type OrgGroup = typeof orgGroups.$inferSelect
export type OrgRole = typeof orgRoles.$inferSelect

export type User = typeof users.$inferSelect
export type Problem = typeof problems.$inferSelect
export type TestCase = typeof testCases.$inferSelect
export type Contest = typeof contests.$inferSelect
export type Submission = typeof submissions.$inferSelect

/**
 * A course: an ordered outline of modules, each with problems and questions, written once
 * by an owner (the platform or a college) and used by any number of classes.
 */
export const courses = pgTable(
  "courses",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    published: boolean("published").notNull().default(false),
    /** Like the library's: the platform's courses reach every college, chosen ones, or staff. */
    sharing: text("sharing").$type<Sharing>().notNull().default("owner"),
    copiedFrom: uuid("copied_from"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("courses_by_org").on(table.orgId)]
)

/**
 * A module of a course. Release rules: `openAfterDays` after the class starts the course,
 * and/or `afterPrevious` (once the student has finished the module before it).
 */
export const courseModules = pgTable(
  "course_modules",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    position: integer("position").notNull().default(0),
    openAfterDays: integer("open_after_days"),
    afterPrevious: boolean("after_previous").notNull().default(false),
  },
  (table) => [
    index("course_modules_by_course").on(table.courseId, table.position),
  ]
)

/** A problem, question or reading in a module, in order. */
export const courseItems = pgTable(
  "course_items",
  {
    moduleId: uuid("module_id")
      .notNull()
      .references(() => courseModules.id, { onDelete: "cascade" }),
    itemType: text("item_type")
      .$type<"problem" | "question" | "reading">()
      .notNull(),
    itemId: uuid("item_id").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.moduleId, table.itemType, table.itemId] }),
    index("course_items_by_item").on(table.itemType, table.itemId),
  ]
)

/**
 * A lesson page written for a course: markdown read on its own page, in the module's order
 * (a `course_items` row of type "reading" points at it). It belongs to its course; a copy of
 * the course copies its readings.
 */
export const courseReadings = pgTable(
  "course_readings",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Markdown. */
    body: text("body").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("course_readings_by_course").on(table.courseId)]
)

/** A student marked a reading as read. */
export const courseReadingProgress = pgTable(
  "course_reading_progress",
  {
    readingId: uuid("reading_id")
      .notNull()
      .references(() => courseReadings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    doneAt: timestamp("done_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.readingId, table.userId] })]
)

/**
 * A module's graded checkpoint, at most one of each kind per module: a quiz (questions that
 * mark themselves), a lab (problems scored by graded submissions made during the attempt)
 * or a project (a GitHub repository a teacher marks out of `points`). Each counts toward
 * the course grade by `weight`. Ids follow the module and kind across outline saves, so
 * attempts and marks stay.
 */
export const courseCheckpoints = pgTable(
  "course_checkpoints",
  {
    id: id(),
    moduleId: uuid("module_id")
      .notNull()
      .references(() => courseModules.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"quiz" | "lab" | "project">().notNull(),
    title: text("title").notNull(),
    /** Markdown. */
    instructions: text("instructions").notNull().default(""),
    /** Minutes from starting, for quizzes and labs; null for no limit. */
    timeLimit: integer("time_limit"),
    weight: integer("weight").notNull().default(1),
    /** A project's mark is out of this. */
    points: integer("points").notNull().default(100),
  },
  (table) => [
    uniqueIndex("course_checkpoints_module_kind").on(
      table.moduleId,
      table.kind
    ),
  ]
)

/** A quiz's questions or a lab's problems, in order, each worth `points`. */
export const courseCheckpointItems = pgTable(
  "course_checkpoint_items",
  {
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => courseCheckpoints.id, { onDelete: "cascade" }),
    itemType: text("item_type").$type<"problem" | "question">().notNull(),
    itemId: uuid("item_id").notNull(),
    points: integer("points").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.checkpointId, table.itemType, table.itemId] }),
    index("course_checkpoint_items_by_item").on(table.itemType, table.itemId),
  ]
)

/** A student's one attempt at a quiz or lab: from starting until finished or out of time. */
export const courseAttempts = pgTable(
  "course_attempts",
  {
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => courseCheckpoints.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Null when the checkpoint has no time limit. */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.checkpointId, table.userId] })]
)

/** A student's saved answer to a quiz checkpoint's question. */
export const courseQuizAnswers = pgTable(
  "course_quiz_answers",
  {
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => courseCheckpoints.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<string[] | string>().notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.checkpointId, table.userId, table.questionId],
    }),
  ]
)

/** A project checkpoint handed in: a repository pinned to a commit, and its mark. */
export const courseProjectSubmissions = pgTable(
  "course_project_submissions",
  {
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => courseCheckpoints.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    repoUrl: text("repo_url").notNull(),
    ref: text("ref"),
    commitSha: text("commit_sha"),
    note: text("note").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    mark: integer("mark"),
    feedback: text("feedback").notNull().default(""),
    markedBy: uuid("marked_by").references(() => users.id, {
      onDelete: "set null",
    }),
    markedAt: timestamp("marked_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.checkpointId, table.userId] })]
)

/** A course taught to a class, starting on a day (module release counts from it). */
export const courseClasses = pgTable(
  "course_classes",
  {
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD */
    startsOn: text("starts_on").notNull(),
    /** Assigned training: finish by this day (YYYY-MM-DD). */
    dueOn: text("due_on"),
    /** Assigned training: done again every this many months (compliance). */
    renewMonths: integer("renew_months"),
    addedBy: uuid("added_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.courseId, table.groupId] }),
    index("course_classes_by_group").on(table.groupId),
  ]
)

/** A student's latest answer to a course's practice question; they may try again. */
export const practiceAnswers = pgTable(
  "practice_answers",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<string[] | string>().notNull(),
    correct: boolean("correct").notNull(),
    tries: integer("tries").notNull().default(1),
    answeredAt: timestamp("answered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.questionId] })]
)

/** What a template holds: an assignment or exam without its dates, address or audience. */
export interface TemplateContent {
  allowLate: boolean
  latePenaltyPercent: number
  holdFeedback: boolean
  /** Lab networks belong to each use, so a template's exam has none. */
  exam: ExamSettings | null
  problems: { problemId: string; points: number; rubric: RubricCriterion[] }[]
  questions: { questionId: string; points: number }[]
}

/**
 * An assignment or exam written once and used many times: each use is an ordinary
 * assignment for a class (or the platform) with its own dates (`assignments.template_id`).
 */
export const templates = pgTable(
  "templates",
  {
    id: id(),
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    content: jsonb("content").$type<TemplateContent>().notNull(),
    /** Drafts can't be used yet. */
    published: boolean("published").notNull().default(true),
    sharing: text("sharing").$type<Sharing>().notNull().default("owner"),
    copiedFrom: uuid("copied_from"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("templates_by_org").on(table.orgId)]
)

/**
 * A student's write-up of how they solved a public library problem, with code copied from one of
 * their accepted submissions (so it passes). One per person per problem. Readable by people
 * who've solved it (features/solutions).
 */
export const solutionPosts = pgTable(
  "solution_posts",
  {
    id: id(),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** The write-up, in markdown. */
    body: text("body").notNull(),
    language: text("language").notNull(),
    code: text("code").notNull(),
    /** The accepted submission the code came from. */
    submissionId: uuid("submission_id").references(() => submissions.id, {
      onDelete: "set null",
    }),
    votes: integer("votes").notNull().default(0),
    /** Readers who reported it; moderators see the most reported first. */
    reports: integer("reports").notNull().default(0),
    /** Hidden by a moderator: only they and the author see it. */
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("solution_posts_one_each").on(table.problemId, table.authorId),
    index("solution_posts_problem").on(table.problemId, table.votes),
  ]
)

export const solutionVotes = pgTable(
  "solution_votes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => solutionPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })]
)

/** Who reported which post, so each person reports a post once. */
export const solutionReports = pgTable(
  "solution_reports",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => solutionPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })]
)

export const solutionComments = pgTable(
  "solution_comments",
  {
    id: id(),
    postId: uuid("post_id")
      .notNull()
      .references(() => solutionPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [index("solution_comments_post").on(table.postId, table.createdAt)]
)

/**
 * A class's discussion: threads (no parent) and their replies. Anonymous posts hide the
 * author from classmates, never from teachers. Teachers pin, lock, hide and mark answers.
 */
export const discussionPosts = pgTable(
  "discussion_posts",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => orgGroups.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references(
      (): AnyPgColumn => discussionPosts.id,
      {
        onDelete: "cascade",
      }
    ),
    authorId: uuid("author_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Threads only. */
    title: text("title").notNull().default(""),
    body: text("body").notNull(),
    anonymous: boolean("anonymous").notNull().default(false),
    pinned: boolean("pinned").notNull().default(false),
    locked: boolean("locked").notNull().default(false),
    /** Hidden by a teacher: only teachers and the author see it. */
    hidden: boolean("hidden").notNull().default(false),
    /** Deleted with replies under it: kept as "deleted" so the replies make sense. */
    deleted: boolean("deleted").notNull().default(false),
    /** Threads: the reply a teacher marked as the answer. */
    answerId: uuid("answer_id"),
    createdAt: createdAt(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    /** Threads: when it or a reply was last posted, for ordering. */
    activityAt: timestamp("activity_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("discussion_threads").on(table.groupId, table.activityAt),
    index("discussion_replies").on(table.parentId, table.createdAt),
  ]
)

/** One person's +1 on a post. */
export const discussionVotes = pgTable(
  "discussion_votes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => discussionPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })]
)

/**
 * One student's review of a classmate's final submission for an assignment problem.
 * Written against the problem's rubric (or one overall score); never changes marks.
 */
export const peerReviews = pgTable(
  "peer_reviews",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The author's work as it was when reviews were handed out. */
    submissionId: uuid("submission_id").references(() => submissions.id, {
      onDelete: "set null",
    }),
    scores: jsonb("scores")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    comment: text("comment").notNull().default(""),
    lineComments: jsonb("line_comments")
      .$type<{ path: string; line: number; body: string }[]>()
      .notNull()
      .default([]),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** Hidden by a teacher: its author doesn't see it. */
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("peer_reviews_pair").on(
      table.assignmentId,
      table.problemId,
      table.reviewerId,
      table.authorId
    ),
    index("peer_reviews_reviewer").on(table.reviewerId),
  ]
)

/**
 * A certificate given to a student: for finishing a course in a class, or one a teacher
 * writes. Anyone can check it at /certificates/<code>; revoked ones say so.
 */
export const certificates = pgTable(
  "certificates",
  {
    id: id(),
    /** Short and public: what the verification page is found by. */
    code: text("code").notNull().unique(),
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"course" | "custom" | "graduation">().notNull(),
    /** The course it's for (kind course). */
    sourceId: uuid("source_id"),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    issuedBy: uuid("issued_by").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedAt: timestamp("issued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** For training that must be renewed: no longer valid after this day (YYYY-MM-DD). */
    expiresOn: text("expires_on"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("certificates_by_user").on(table.userId),
    index("certificates_by_group").on(table.groupId),
  ]
)

/** Project work in an assignment: handed in as a GitHub repository, marked by a teacher. */
export const assignmentProjects = pgTable(
  "assignment_projects",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Markdown: what to build and how it's marked. */
    instructions: text("instructions").notNull().default(""),
    points: integer("points").notNull().default(10),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    index("assignment_projects_by_assignment").on(
      table.assignmentId,
      table.position
    ),
  ]
)

/**
 * A student's repository for a project, pinned to the commit it was at when handed in, so
 * later pushes don't change what's marked. Handing in again replaces it.
 */
export const projectSubmissions = pgTable(
  "project_submissions",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => assignmentProjects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** https://github.com/owner/repo */
    repoUrl: text("repo_url").notNull(),
    ref: text("ref"),
    commitSha: text("commit_sha"),
    note: text("note").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    late: boolean("late").notNull().default(false),
    mark: integer("mark"),
    feedback: text("feedback").notNull().default(""),
    markedBy: uuid("marked_by").references(() => users.id, {
      onDelete: "set null",
    }),
    markedAt: timestamp("marked_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })]
)

/*
 * LTI 1.3: learning platforms (Moodle, Canvas, Blackboard) an organization connects, so
 * their courses open GretLab with people signed in and grades go back. features/lti.
 */

/** An LMS registration: what the LMS gave the organization's admin. */
export const ltiPlatforms = pgTable(
  "lti_platforms",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    issuer: text("issuer").notNull(),
    clientId: text("client_id").notNull(),
    deploymentIds: jsonb("deployment_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    authUrl: text("auth_url").notNull(),
    tokenUrl: text("token_url").notNull(),
    jwksUrl: text("jwks_url").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("lti_platforms_client").on(table.issuer, table.clientId),
  ]
)

/**
 * A college's single sign-on with OpenID Connect (features/sso). The organization sets the
 * identity provider; the domains it may vouch for are set by platform staff, so a college can
 * never claim someone else's address. Staff may give domains before the IdP is set up, so the
 * IdP's fields start empty; it can't be switched on until they're filled.
 */
export const orgSso = pgTable("org_sso", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  issuer: text("issuer").notNull().default(""),
  clientId: text("client_id").notNull().default(""),
  /** Sealed (lib/sealed.ts, purpose "sso"); never sent back to anyone. */
  clientSecret: text("client_secret").notNull().default(""),
  /** From the issuer's discovery document, read when saved. */
  authorizationEndpoint: text("authorization_endpoint").notNull().default(""),
  tokenEndpoint: text("token_endpoint").notNull().default(""),
  jwksUri: text("jwks_uri").notNull().default(""),
  /** Email domains it may sign in, set by platform staff (platform.orgs.manage). */
  domains: text("domains").array().notNull().default([]),
  enabled: boolean("enabled").notNull().default(false),
  /** Addresses on its domains may only sign in through it: no password, no other Google. */
  required: boolean("required").notNull().default(false),
  updatedAt: updatedAt(),
})

/**
 * A domain a college says it owns, proved with a DNS TXT record (features/sso): the record
 * `_gretlab-challenge.<domain>` holding `gretlab-verify=<token>`. Verified, the domain joins its
 * single sign-on's domains.
 */
export const ssoDomainClaims = pgTable(
  "sso_domain_claims",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    token: text("token").notNull(),
    createdAt: createdAt(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.domain] })]
)

/** A college sign-in in flight: state, nonce and PKCE verifier, used once within minutes. */
export const ssoStates = pgTable("sso_states", {
  state: text("state").primaryKey(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  nonce: text("nonce").notNull(),
  verifier: text("verifier").notNull(),
  /** Where to go afterwards: a path on this site. */
  next: text("next").notNull().default("/home"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
})

/** Who a college's IdP says someone is (its stable subject), linked to their account. */
export const ssoUsers = pgTable(
  "sso_users",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sub: text("sub").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.sub] })]
)

/** A sign-in handshake in flight: state and nonce, used once, short-lived. */
export const ltiStates = pgTable("lti_states", {
  state: text("state").primaryKey(),
  nonce: text("nonce").notNull(),
  platformId: uuid("platform_id")
    .notNull()
    .references(() => ltiPlatforms.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
})

/** Who an LMS user is here. */
export const ltiUsers = pgTable(
  "lti_users",
  {
    platformId: uuid("platform_id")
      .notNull()
      .references(() => ltiPlatforms.id, { onDelete: "cascade" }),
    sub: text("sub").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.platformId, table.sub] }),
    index("lti_users_user").on(table.userId),
  ]
)

/** An LMS course, linked by an admin to one of the organization's classes. */
export const ltiContexts = pgTable(
  "lti_contexts",
  {
    id: id(),
    platformId: uuid("platform_id")
      .notNull()
      .references(() => ltiPlatforms.id, { onDelete: "cascade" }),
    contextId: text("context_id").notNull(),
    title: text("title").notNull().default(""),
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("lti_contexts_key").on(table.platformId, table.contextId),
  ]
)

/** A link in an LMS course that opens an assignment, with its gradebook column there. */
export const ltiLinks = pgTable(
  "lti_links",
  {
    id: id(),
    platformId: uuid("platform_id")
      .notNull()
      .references(() => ltiPlatforms.id, { onDelete: "cascade" }),
    resourceLinkId: text("resource_link_id").notNull(),
    contextId: uuid("context_id").references(() => ltiContexts.id, {
      onDelete: "set null",
    }),
    assignmentId: uuid("assignment_id").references(() => assignments.id, {
      onDelete: "set null",
    }),
    /** Where its scores go (LTI Assignment and Grade Services). */
    lineItemUrl: text("line_item_url"),
    title: text("title").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("lti_links_key").on(table.platformId, table.resourceLinkId),
  ]
)

/** A teacher choosing what to add to an LMS course (deep linking), short-lived. */
export const ltiDeepLinks = pgTable("lti_deep_links", {
  id: id(),
  platformId: uuid("platform_id")
    .notNull()
    .references(() => ltiPlatforms.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  deploymentId: text("deployment_id").notNull(),
  returnUrl: text("return_url").notNull(),
  data: text("data"),
  contextId: uuid("context_id").references(() => ltiContexts.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
})

/** GretLab's own signing keys (deep linking responses, grade service tokens). */
export const ltiKeys = pgTable("lti_keys", {
  kid: text("kid").primaryKey(),
  privateKey: text("private_key").notNull(),
  publicJwk: jsonb("public_jwk").$type<Record<string, string>>().notNull(),
  createdAt: createdAt(),
})

/**
 * An organization's events (the "events" module): a meetup, workshop or talk, for everyone
 * or one group (and the groups inside it), in person or online, with an optional capacity.
 */
export const orgEvents = pgTable(
  "org_events",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** null: everyone in the organization. */
    groupId: uuid("group_id").references(() => orgGroups.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    location: text("location").notNull().default(""),
    /** An online meeting's address; shown only to people going. */
    link: text("link").notNull().default(""),
    /** Places; null for no limit. Past it, people wait. */
    capacity: integer("capacity"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [index("org_events_by_org").on(table.orgId, table.startsAt)]
)

/** Who's coming to an event: going, waiting for a place, or not going. */
export const eventRsvps = pgTable(
  "event_rsvps",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => orgEvents.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<"going" | "waitlist" | "not_going">()
      .notNull(),
    /** When they last said they were coming: their place in the queue. */
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId] }),
    index("event_rsvps_by_user").on(table.userId),
  ]
)

export type OrgEvent = typeof orgEvents.$inferSelect

/**
 * Email wording changed from its default (Dashboard › Emails): one row per template key
 * (packages/judge/src/emails.ts), plus "layout" for the shared footer. No row: the default.
 */
export const emailTemplates = pgTable("email_templates", {
  key: text("key").primaryKey(),
  subject: text("subject").notNull().default(""),
  body: text("body").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: updatedAt(),
})

/**
 * Background jobs (apps/web/features/jobs; rules in packages/judge/src/jobs.ts): long work done
 * in small steps outside the request that asked for it. `cursor` is where the next step starts;
 * a step holds the job (`locked_by`, `locked_until`) and only its holder may save it.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    kind: text("kind").notNull(),
    /** The organization it works on; null for the platform's. */
    orgId: uuid("org_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    /** `uploading`: an import's file is still arriving in parts (job_rows); nothing runs it. */
    status: text("status")
      .$type<"uploading" | "queued" | "running" | "done" | "failed" | "cancelled">()
      .notNull()
      .default("queued"),
    input: jsonb("input").$type<Record<string, unknown>>().notNull().default({}),
    cursor: jsonb("cursor").$type<unknown>(),
    progress: integer("progress").notNull().default(0),
    total: integer("total"),
    /** What it did: a summary line, up to 500 lines of report, and figures for the page. */
    result: jsonb("result").$type<{
      summary: string
      lines?: string[]
      data?: Record<string, unknown>
    }>(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lockedBy: text("locked_by"),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("jobs_due").on(table.status, table.nextAttemptAt),
    index("jobs_by").on(table.createdBy, table.createdAt),
  ]
)

/** A job's output file (an export), kept a day; written a part at a time. */
export const jobFiles = pgTable("job_files", {
  jobId: uuid("job_id")
    .primaryKey()
    .references(() => jobs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  /** The parts as they're written; cleared once the finished file is in R2 (`key`). */
  data: bytea("data"),
  storedIn: text("stored_in").$type<"db" | "r2">().notNull().default("db"),
  key: text("key"),
  createdAt: createdAt(),
})

/**
 * An import's rows, uploaded in parts before its job runs (a request body can't hold 50,000
 * rows). Each part is sealed (lib/sealed.ts, purpose "job-rows"): imports carry birth dates,
 * phones and addresses. Deleted once the import is committed, cancelled or a day old.
 */
export const jobRows = pgTable(
  "job_rows",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    count: integer("count").notNull(),
    data: text("data").notNull(),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.seq] })]
)

/**
 * An organization's plan (apps/web/features/billing; rules in packages/judge/src/billing.ts):
 * what it bought, for which period, and who it bills. The features are mirrored on
 * organizations.plan_features, which the module rules read.
 */
export const subscriptions = pgTable("subscriptions", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  /** free (the free allowance), active (paid), past_due, paused, custom (set by staff). */
  status: text("status")
    .$type<"free" | "active" | "past_due" | "paused" | "custom">()
    .notNull()
    .default("free"),
  period: text("period").$type<"month" | "semester" | "year">().notNull().default("year"),
  features: jsonb("features").$type<string[]>().notNull().default([]),
  students: integer("students").notNull().default(0),
  staff: integer("staff").notNull().default(0),
  judges: integer("judges").notNull().default(0),
  storagePacks: integer("storage_packs").notNull().default(0),
  periodStart: timestamp("period_start", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  /** The price list it bought at, kept until the next period (prices are locked for it). */
  prices: jsonb("prices").$type<Record<string, unknown> | null>(),
  /** What one period costs, before GST, in rupees. */
  price: integer("price").notNull().default(0),
  discountPercent: integer("discount_percent").notNull().default(0),
  /** A smaller plan for the next period (removals wait for renewal). */
  next: jsonb("next").$type<Record<string, unknown> | null>(),
  /** When students or staff first went over what was bought (limits give 30 days' grace). */
  overSince: timestamp("over_since", { withTimezone: true }),
  /** The last limit or payment notice sent to the owners ("students:near", "period:past_due"), so each goes once. */
  notice: text("notice").notNull().default(""),
  notes: text("notes").notNull().default(""),
  // Who the invoices are for.
  legalName: text("legal_name").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  address: text("address").notNull().default(""),
  billingEmail: text("billing_email").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
})

/** A payment for a plan: a new period, a renewal, or an addition mid-period (Razorpay). */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"new" | "renew" | "upgrade">().notNull(),
    /** The plan to apply once paid, with its period. */
    change: jsonb("change").$type<Record<string, unknown>>().notNull(),
    amount: integer("amount").notNull(),
    cgst: integer("cgst").notNull().default(0),
    sgst: integer("sgst").notNull().default(0),
    igst: integer("igst").notNull().default(0),
    total: integer("total").notNull(),
    /** A referral code applied to it (features/referrals), and the rupees it took off. */
    coupon: text("coupon"),
    discount: integer("discount").notNull().default(0),
    // abandoned: replaced by another change before it was paid; refund_due: paid anyway, to refund.
    status: text("status").$type<"created" | "paid" | "failed" | "abandoned" | "refund_due">().notNull().default("created"),
    razorpayOrderId: text("razorpay_order_id").unique(),
    razorpayPaymentId: text("razorpay_payment_id"),
    invoiceNumber: text("invoice_number").unique(),
    /** The invoice as issued (seller, buyer, lines), so a reprint matches. */
    invoice: jsonb("invoice").$type<Record<string, unknown> | null>(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (table) => [index("payments_org").on(table.orgId, table.createdAt)]
)

/** The last invoice number given in each financial year ("2026-27"). */
export const invoiceCounters = pgTable("invoice_counters", {
  financialYear: text("financial_year").primaryKey(),
  last: integer("last").notNull().default(0),
})

/**
 * Alumni: an organization's graduates (added when marked graduated, or by the office for older
 * batches) and the profile they keep. Members are listed in the directory only when they choose.
 */
export const alumni = pgTable(
  "alumni",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    passingYear: integer("passing_year"),
    /** The branch (the top group they sat under), as a name, so it outlives the group. */
    branch: text("branch").notNull().default(""),
    /** graduated (marked so here) or added (by the office). */
    source: text("source").$type<"graduated" | "added">().notNull().default("graduated"),
    company: text("company").notNull().default(""),
    role: text("role").notNull().default(""),
    city: text("city").notNull().default(""),
    higherStudies: text("higher_studies").notNull().default(""),
    linkedin: text("linkedin").notNull().default(""),
    note: text("note").notNull().default(""),
    /** Sealed (purpose "alumni"). */
    phone: text("phone"),
    listed: boolean("listed").notNull().default(false),
    contactable: boolean("contactable").notNull().default(false),
    /** When they last updated their profile themselves. */
    profileUpdatedAt: timestamp("profile_updated_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    index("alumni_org_year").on(table.orgId, table.passingYear),
  ]
)

/** Alumni notices and events (from the office) and job posts (from alumni or the office). */
export const alumniPosts = pgTable(
  "alumni_posts",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").$type<"notice" | "event" | "job">().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** A job's company, role kind (job or internship), place, how to apply and closing day. */
    company: text("company").notNull().default(""),
    jobType: text("job_type").$type<"" | "job" | "internship">().notNull().default(""),
    location: text("location").notNull().default(""),
    apply: text("apply").notNull().default(""),
    closesOn: text("closes_on"),
    /** An event's time and online link. */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    link: text("link").notNull().default(""),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("alumni_posts_org").on(table.orgId, table.createdAt)]
)

/** A current student's "I'm interested" on a job post: shared with its poster, once. */
export const alumniInterests = pgTable(
  "alumni_interests",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => alumniPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })]
)

/**
 * Each student's dues on each fee plan that reaches them, kept for the Dues report (the owner's
 * decision, 4 December 2026): refreshed for everyone by a background job every night and when a
 * plan changes, and for one student whenever they pay, get a concession or a receipt is
 * cancelled. Only plans with something owed have a row.
 */
export const feeDues = pgTable(
  "fee_dues",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => feePlans.id, { onDelete: "cascade" }),
    owed: integer("owed").notNull(),
    overdue: integer("overdue").notNull(),
    daysLate: integer("days_late").notNull().default(0),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.studentId, table.planId] }),
    index("fee_dues_org_overdue").on(table.orgId, table.overdue),
  ]
)
