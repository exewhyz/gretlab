import {
  KINDS,
  ORG_TYPE_CONFIG,
  ORG_TYPES,
  type KindTerms,
  type OrgType,
} from "./org-types.ts"
import type { Permission } from "./permissions.ts"

/*
 * The org dashboard's navigation, as data. Each feature is one entry naming its group, the
 * permissions that reveal it, the org types it applies to, and (optionally) the module that
 * must be enabled for it. The sidebar is rendered from this list, grouped and filtered, so
 * adding a feature or a new org type is an edit here, not new code across components.
 *
 * Core features (no `module`) are always eligible; a feature with a `module` shows only when
 * that module is enabled for the org (tenant-type config). This is what lets a college turn
 * on attendance, timetable, library and the rest while a lean cohort leaves them off.
 */

/** The fixed, named sidebar groups, in order. Every feature belongs to exactly one. */
export const NAV_GROUPS = [
  "Overview",
  "People",
  "Academics",
  "Every day",
  "Campus",
  "Fees",
  "Coding lab",
  "School",
] as const
export type NavGroup = (typeof NAV_GROUPS)[number]

export interface NavItem {
  key: string
  label: string
  /** Appended to /orgs/<slug>/manage. */
  path: string
  group: NavGroup
  /** Shown if the viewer holds any of these (empty = always). */
  anyOf: Permission[]
  /** Org types this applies to; omitted = all. */
  orgTypes?: OrgType[]
  /** A toggleable module key; omitted = core, always eligible. */
  module?: string
  /** A plan feature it needs (billing.ts), for pages that aren't a module (Courses, LMS). */
  feature?: string
  /** A different label for some org types (e.g. Groups is \"Classes\" in a school). */
  labels?: Partial<Record<OrgType, string>>
  /** Named with the kind's own word (Students, Learners, Employees). Wins over `labels`. */
  term?: keyof KindTerms
  /**
   * The page needs `anyOf` across the whole organization, not just in some groups (a class
   * teacher may see their class's members, but the Roles page is the organization's).
   */
  wholeOrg?: boolean
}

/** The current org features, grouped. New modules (attendance, timetable, ...) are added here. */
export const ORG_NAV: NavItem[] = [
  {
    key: "overview",
    label: "Overview",
    path: "",
    group: "Overview",
    anyOf: [],
  },

  {
    key: "members",
    label: "Members",
    path: "/members",
    group: "People",
    anyOf: ["org.members.view", "org.members.invite"],
  },
  {
    key: "groups",
    label: "Groups",
    path: "/groups",
    group: "People",
    anyOf: ["org.members.view", "org.groups.manage"],
    labels: Object.fromEntries(
      ORG_TYPES.map((t) => [t, ORG_TYPE_CONFIG[t].groupsLabel])
    ),
  },
  {
    key: "roles",
    label: "Roles",
    path: "/roles",
    group: "People",
    anyOf: ["org.roles.manage", "org.members.view"],
    wholeOrg: true,
  },
  {
    key: "invites",
    label: "Invites",
    path: "/invites",
    group: "People",
    anyOf: ["org.members.invite"],
  },
  {
    key: "import",
    label: "Import",
    path: "/import",
    group: "People",
    anyOf: ["org.members.import"],
  },
  {
    key: "admissions",
    label: "Admissions",
    path: "/admissions",
    group: "People",
    anyOf: ["admissions.manage"],
    module: "admissions",
  },
  {
    key: "students",
    label: "Students",
    term: "learners",
    path: "/students",
    group: "People",
    anyOf: ["students.view", "students.edit"],
    module: "records",
  },
  {
    key: "parents",
    label: "Parents",
    term: "guardians",
    path: "/parents",
    group: "People",
    anyOf: ["parents.view", "parents.link"],
    module: "parents",
  },

  {
    key: "assignments",
    label: "Assignments",
    path: "/assignments",
    group: "Coding lab",
    anyOf: ["assignments.manage", "gradebook.view"],
    module: "coding",
  },
  {
    key: "academic-years",
    label: "Academic years",
    term: "periods",
    path: "/academic-years",
    group: "Academics",
    anyOf: ["students.years"],
    module: "records",
  },
  {
    key: "exams",
    label: "Exams",
    term: "assessments",
    path: "/exams",
    group: "Academics",
    anyOf: ["exams.setup", "exams.marks", "exams.view"],
    module: "exams",
  },
  {
    key: "subjects",
    label: "Subjects",
    path: "/subjects",
    group: "Academics",
    anyOf: [
      "subjects.create",
      "subjects.edit",
      "subjects.delete",
      "subjects.assign",
    ],
    module: "subjects",
  },
  {
    key: "timetable",
    label: "Timetable",
    path: "/timetable",
    group: "Academics",
    anyOf: ["timetable.periods", "timetable.edit"],
    module: "timetable",
  },
  {
    key: "fees",
    label: "Fees",
    path: "/fees",
    group: "Fees",
    anyOf: ["fees.setup", "fees.collect", "fees.concede", "fees.view"],
    module: "finance",
  },
  {
    key: "books",
    label: "Books",
    path: "/books",
    group: "Campus",
    anyOf: ["library.catalog", "library.lend"],
    module: "library",
  },
  {
    key: "transport",
    label: "Transport",
    path: "/transport",
    group: "Campus",
    anyOf: ["transport.routes", "transport.assign"],
    module: "transport",
  },
  {
    key: "hostel",
    label: "Hostel",
    path: "/hostel",
    group: "Campus",
    anyOf: ["hostel.rooms", "hostel.allot"],
    module: "hostel",
  },
  {
    key: "my-timetable",
    label: "My timetable",
    path: "/my-timetable",
    group: "Academics",
    anyOf: ["teaching.log", "attendance.mark"],
    module: "timetable",
  },
  {
    key: "attendance",
    label: "Attendance",
    path: "/attendance",
    group: "Every day",
    anyOf: ["attendance.mark", "attendance.view"],
    module: "attendance",
  },
  {
    key: "staff-attendance",
    label: "Staff attendance",
    path: "/staff-attendance",
    group: "Every day",
    anyOf: ["staff_attendance.mark", "staff_attendance.view"],
    module: "staffAttendance",
  },
  {
    key: "templates",
    label: "Templates",
    path: "/templates",
    group: "Coding lab",
    anyOf: ["assignments.manage"],
    module: "coding",
  },
  {
    key: "contests",
    label: "Contests",
    path: "/contests",
    group: "Coding lab",
    anyOf: ["contests.manage"],
    module: "coding",
  },

  {
    key: "library",
    label: "Library",
    path: "/library",
    group: "Coding lab",
    anyOf: ["problems.manage", "assignments.manage", "contests.manage"],
    module: "coding",
  },
  {
    key: "courses",
    feature: "courses",
    label: "Courses",
    path: "/courses",
    group: "Academics",
    anyOf: ["problems.manage", "assignments.manage", "contests.manage"],
  },
  {
    key: "problems",
    label: "Problems",
    path: "/problems",
    group: "Coding lab",
    anyOf: ["problems.manage"],
    module: "coding",
  },
  {
    // Similar code among one assignment's or contest's students (features/plagiarism).
    key: "plagiarism",
    label: "Plagiarism check",
    path: "/plagiarism",
    group: "Coding lab",
    anyOf: ["gradebook.view", "contests.manage"],
    module: "coding",
  },
  {
    // The organization's own study plans (features/catalog/org-plans.ts): managed across it.
    key: "study-plans",
    label: "Study plans",
    path: "/study-plans",
    group: "Coding lab",
    anyOf: ["problems.manage"],
    module: "coding",
    wholeOrg: true,
  },
  {
    key: "questions",
    label: "Questions",
    path: "/questions",
    group: "Coding lab",
    anyOf: ["problems.manage"],
    module: "coding",
  },

  {
    key: "reports",
    label: "Reports",
    path: "/reports",
    group: "School",
    anyOf: ["reports.view"],
  },
  {
    key: "attendance-report",
    label: "Attendance report",
    path: "/attendance-report",
    group: "School",
    anyOf: ["attendance.view", "attendance.mark"],
    module: "attendance",
  },
  {
    key: "training",
    label: "Training",
    path: "/training",
    group: "Academics",
    anyOf: ["gradebook.view", "assignments.manage"],
    module: "training",
  },
  {
    key: "progress",
    feature: "runs",
    label: "Progress",
    path: "/progress",
    group: "Academics",
    anyOf: ["gradebook.view"],
    // Kinds whose groups run between dates: a cohort's weeks, a batch's run.
    orgTypes: ORG_TYPES.filter((t) => KINDS[t].groupDates),
  },
  {
    key: "outcomes",
    feature: "outcomes",
    label: "Outcomes",
    path: "/outcomes",
    group: "Academics",
    anyOf: ["org.outcomes.manage", "assignments.manage", "reports.view"],
  },
  {
    key: "activity",
    label: "Activity",
    path: "/activity",
    group: "School",
    anyOf: ["org.audit.view"],
  },

  {
    key: "notices",
    label: "Notices",
    path: "/notes",
    group: "Every day",
    anyOf: ["notices.manage"],
  },
  {
    key: "notifications",
    label: "Notifications",
    path: "/notifications",
    group: "School",
    anyOf: ["org.notifications.manage"],
  },

  {
    // Feedback rounds (features/feedback-rounds): who teaches whom comes from Subjects.
    key: "feedback-rounds",
    label: "Feedback rounds",
    path: "/feedback-rounds",
    group: "Academics",
    anyOf: ["feedback_rounds.manage"],
    module: "subjects",
    wholeOrg: true,
  },
  {
    // A teacher's own results from feedback rounds.
    key: "my-feedback",
    label: "My feedback",
    path: "/feedback-rounds/mine",
    group: "Academics",
    anyOf: ["teaching.log", "feedback_rounds.manage"],
    module: "subjects",
  },
  {
    key: "holidays",
    label: "Holidays",
    path: "/holidays",
    group: "Every day",
    anyOf: ["org.settings.manage"],
    wholeOrg: true,
  },
  {
    key: "colleges",
    label: "Affiliated colleges",
    path: "/colleges",
    group: "Academics",
    anyOf: ["university.colleges", "university.view"],
    orgTypes: ["university"],
    module: "affiliation",
    wholeOrg: true,
  },
  {
    key: "placements",
    label: "Placements",
    path: "/placements",
    group: "Academics",
    anyOf: ["placement.drives", "placement.view"],
    orgTypes: ["college", "university"],
    module: "placement",
    wholeOrg: true,
  },
  {
    key: "payroll",
    label: "Payroll",
    path: "/payroll",
    group: "School",
    anyOf: ["payroll.prepare", "payroll.approve", "payroll.view"],
    module: "payroll",
    wholeOrg: true,
  },
  {
    key: "alumni",
    label: "Alumni",
    path: "/alumni",
    group: "People",
    anyOf: ["alumni.view", "alumni.posts", "alumni.add"],
    module: "alumni",
    wholeOrg: true,
  },
  {
    key: "research",
    label: "Research",
    path: "/research",
    group: "Academics",
    anyOf: ["research.verify", "research.view"],
    orgTypes: ["college", "university"],
    module: "research",
    wholeOrg: true,
  },
  {
    // A teacher's own publications, patents, projects and scholars.
    key: "my-research",
    label: "My research",
    path: "/research/mine",
    group: "Academics",
    anyOf: ["teaching.log"],
    orgTypes: ["college", "university"],
    module: "research",
  },
  {
    key: "accreditation",
    label: "NIRF and NAAC",
    path: "/accreditation",
    group: "Academics",
    anyOf: ["accreditation.view", "accreditation.programs"],
    orgTypes: ["college", "university"],
    module: "accreditation",
    wholeOrg: true,
  },
  {
    key: "university-oversight",
    label: "Oversight",
    path: "/oversight",
    group: "Academics",
    anyOf: ["university.view", "university.colleges"],
    orgTypes: ["university"],
    module: "affiliation",
    wholeOrg: true,
  },
  {
    key: "university-syllabus",
    label: "Syllabus",
    path: "/syllabus",
    group: "Academics",
    anyOf: ["university.syllabus", "university.view"],
    orgTypes: ["university"],
    module: "affiliation",
    wholeOrg: true,
  },
  {
    key: "university-registrations",
    label: "Registrations",
    path: "/registrations",
    group: "Academics",
    anyOf: ["university.registrations", "university.view"],
    orgTypes: ["university"],
    module: "affiliation",
    wholeOrg: true,
  },
  {
    key: "university-exams",
    label: "University exams",
    path: "/university-exams",
    group: "Academics",
    anyOf: ["university.exams", "university.view"],
    orgTypes: ["university"],
    module: "affiliation",
    wholeOrg: true,
  },
  {
    key: "university",
    label: "University",
    path: "/university",
    group: "School",
    anyOf: ["org.settings.manage"],
    orgTypes: ["college"],
    wholeOrg: true,
  },
  {
    key: "settings",
    label: "Settings",
    path: "/settings",
    group: "School",
    anyOf: ["org.settings.manage"],
  },
  {
    key: "billing",
    label: "Plan and billing",
    path: "/billing",
    group: "School",
    anyOf: ["org.billing.manage"],
    wholeOrg: true,
  },
  {
    key: "integrations",
    feature: "api",
    label: "Integrations",
    path: "/integrations",
    group: "School",
    anyOf: ["org.settings.manage"],
    wholeOrg: true,
  },
  {
    // College single sign-on with OpenID Connect (features/sso).
    key: "sso",
    label: "Single sign-on",
    path: "/sso",
    group: "School",
    anyOf: ["org.settings.manage"],
    wholeOrg: true,
  },
  {
    key: "lms",
    feature: "lti",
    label: "LMS (LTI)",
    path: "/lms",
    group: "School",
    anyOf: ["org.settings.lms"],
  },
]

export interface NavContext {
  orgType: OrgType
  /** Held anywhere: across the organization or in some group. */
  can: (permission: Permission) => boolean
  /** Held across the whole organization (for `wholeOrg` items); defaults to `can`. */
  canWholeOrg?: (permission: Permission) => boolean
  /** Enabled toggleable modules; a core feature ignores this. */
  enabledModules?: ReadonlySet<string>
  /** The plan's features; missing or null: no plan limits. */
  planFeatures?: readonly string[] | null
}

export interface NavGroupView {
  group: NavGroup
  /** The heading shown for it in this kind ("School" is "College" in a college). */
  label: string
  items: { key: string; label: string; path: string }[]
}

/** A group's heading for a kind: the "School" group is the kind's own name, and so on. */
export function navGroupLabel(group: NavGroup, type: OrgType) {
  const noun = KINDS[type].noun
  if (group === "School") return noun.charAt(0).toUpperCase() + noun.slice(1)
  if (
    group === "Academics" &&
    (type === "company" || type === "community" || type === "other")
  )
    return "Learning"
  return group
}

/** The groups and items a viewer should see, in order; empty groups are dropped. */
export function visibleOrgNav(
  items: NavItem[],
  ctx: NavContext
): NavGroupView[] {
  const out: NavGroupView[] = []
  for (const group of NAV_GROUPS) {
    const visible = items
      .filter(
        (item) =>
          item.group === group &&
          (!item.orgTypes || item.orgTypes.includes(ctx.orgType)) &&
          (!item.module || (ctx.enabledModules?.has(item.module) ?? false)) &&
          (!item.feature || !ctx.planFeatures || ctx.planFeatures.includes(item.feature)) &&
          (item.anyOf.length === 0 ||
            item.anyOf.some((p) =>
              item.wholeOrg ? (ctx.canWholeOrg ?? ctx.can)(p) : ctx.can(p)
            ))
      )
      .map((item) => ({
        key: item.key,
        label:
          (item.term ? KINDS[ctx.orgType].terms[item.term] : null) ??
          item.labels?.[ctx.orgType] ??
          item.label,
        path: item.path,
      }))
    if (visible.length)
      out.push({
        group,
        label: navGroupLabel(group, ctx.orgType),
        items: visible,
      })
  }
  return out
}
