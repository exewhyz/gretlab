/**
 * What a role inside an organization can allow. Roles are bundles of these, stored per
 * organization; the server checks them on every request with `allows`. Add a permission
 * here only together with the server check that enforces it.
 *
 * Some permissions are fine-grained actions under a coarse parent (`parent`): holding the
 * parent grants every action beneath it (`allows` walks up the chain), so a role with
 * "Set assignments" can do all of create/edit/publish/delete/extend/grade, while a role may
 * instead be given just "Grade & feedback". Existing roles keep working unchanged, because
 * they hold the parents. Keep a child's `module` the same as its parent's.
 */
export const PERMISSIONS = {
  "org.members.view": {
    label: "See members",
    description: "See who is in the organization and in which groups.",
    module: "Members",
  },
  "org.members.invite": {
    label: "Invite and approve",
    description:
      'Create invite links and approve requests to join. Grant this, or just "Approve requests" under it.',
    module: "Members",
  },
  "org.members.manage": {
    label: "Manage members",
    description:
      "Move members between groups and remove them from the organization. Grant this, or the finer actions under it.",
    module: "Members",
  },
  "org.groups.manage": {
    label: "Manage groups",
    description:
      "Create, rename and delete groups such as branches, batches or teams. Grant this, or the finer actions under it.",
    module: "Structure",
  },
  "org.roles.manage": {
    label: "Manage roles",
    description:
      'Create and edit roles and decide what each one allows, and give roles to people. Grant this, or just "Assign roles" under it.',
    module: "Structure",
  },
  "org.settings.manage": {
    label: "Organization settings",
    description:
      "The organization's profile and rules: name, description, who can join, group level names, languages. Grant this, or the finer actions under it (LMS, outcomes, notifications).",
    module: "Structure",
  },
  "org.billing.manage": {
    label: "Manage plan and billing",
    description:
      "The organization's plan: its features, students and staff, how it pays, its billing details and invoices.",
    module: "Structure",
  },
  "problems.manage": {
    label: "Write problems",
    description:
      "The organization's own problems and questions: create, edit, publish and delete. Published problems join the public library, credited to the organization. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "assignments.manage": {
    label: "Set assignments",
    description:
      "Everything about assignments for the groups this applies to: create, edit, publish, delete, extend and grade. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "contests.manage": {
    label: "Run contests",
    description:
      "Everything about contests for the groups this applies to: create, edit, run, delete and grade. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "gradebook.view": {
    label: "See grades",
    description:
      "See assignment marks of students in the groups this applies to.",
    module: "Teaching",
  },
  "gradebook.export": {
    label: "Download grades",
    description: "Download gradebooks as CSV.",
    module: "Teaching",
  },
  "notices.manage": {
    label: "Post notices",
    description:
      "Post and remove notices members see on the organization's page. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "events.manage": {
    label: "Run events",
    description:
      "Create, change and cancel events for the groups this applies to (or everyone), and see who's coming.",
    module: "Events",
  },
  "teaching.log": {
    label: "Log teaching",
    description:
      "Keep the syllabus of the groups this applies to and log the classes taught.",
    module: "Teaching",
  },
  "subjects.manage": {
    label: "Manage subjects",
    description:
      "The subjects the organization teaches, and which classes take them and who teaches them. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "timetable.manage": {
    label: "Manage timetables",
    description: "The organization's periods and school days, and each class's weekly timetable. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "parents.manage": {
    label: "Manage parent accounts",
    description:
      "Link parents to the students of the groups this applies to, and see who they are (Parent accounts module). Grant this, or the finer actions under it.",
    module: "Members",
  },
  "university.manage": {
    label: "Run the university's colleges",
    description:
      "Affiliated colleges, the common syllabus, registering their students, university exams and results, and the overview of each college (Affiliated colleges module). Grant this, or the finer actions under it.",
    module: "University",
  },
  "fees.manage": {
    label: "Manage fees",
    description:
      "Fee heads and plans, collecting fees, concessions and fee reports (Fees module). Grant this, or the finer actions under it.",
    module: "Fees",
  },
  "placement.manage": {
    label: "Run placements",
    description:
      "Companies, drives, rounds, offers, recruiter exports and the placement record (Placements module). Grant this, or the finer actions under it.",
    module: "Placements",
  },
  "alumni.manage": {
    label: "Run the alumni network",
    description:
      "The alumni register, notices and events, and moderating posts (Alumni module). Grant this, or the finer actions under it.",
    module: "Alumni",
  },
  "payroll.manage": {
    label: "Run payroll",
    description:
      "Salary structures, staff pay, monthly runs, payslips and the registers (Payroll module). Grant this, or the finer actions under it.",
    module: "Payroll",
  },
  "research.manage": {
    label: "Run research records",
    description:
      "Verify faculty's publications, patents, projects, consultancy and PhD scholars, and read them all (Research module). Grant this, or the finer actions under it.",
    module: "Research",
  },
  "accreditation.manage": {
    label: "Run accreditation and rankings",
    description:
      "NIRF and NAAC data: the tables, the programs' intakes and durations, and the downloads (Accreditation module). Grant this, or the finer actions under it.",
    module: "Accreditation",
  },
  "library.manage": {
    label: "Run the library",
    description:
      "The library's catalog, its rules, and lending books to members (Library module). Grant this, or the finer actions under it.",
    module: "Campus",
  },
  "transport.manage": {
    label: "Run transport",
    description:
      "Routes, their vehicles and stops, and who rides which route (Transport module). Grant this, or the finer actions under it.",
    module: "Campus",
  },
  "hostel.manage": {
    label: "Run hostels",
    description:
      "Hostels, their rooms and beds, and who stays where (Hostel module). Grant this, or the finer actions under it.",
    module: "Campus",
  },
  "students.manage": {
    label: "Manage student records",
    description:
      "Students' records (admission number, personal details) and their class for each academic year (Student records module). Grant this, or the finer actions under it.",
    module: "Members",
  },
  "exams.manage": {
    label: "Manage exams and results",
    description:
      "Exams, their papers, marks, the grading scale and publishing results (Exams module). Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "leave.manage": {
    label: "Manage leave",
    description:
      "Approve or refuse leave for students and staff, and set the kinds of staff leave (Leave module). Grant this, or the finer actions under it.",
    module: "Members",
  },
  "admissions.manage": {
    label: "Manage admissions",
    description:
      "Open and close admissions, review applications, waitlist or turn them down, and admit students, which creates their record and links the parent (Admissions module).",
    module: "Members",
  },
  "staff_attendance.mark": {
    label: "Take staff attendance",
    description:
      "Mark teachers' and staff's attendance for a day, correct it, and set the late time and self check-in (Staff attendance module).",
    module: "Members",
  },
  "staff_attendance.view": {
    label: "See staff attendance",
    description: "See the staff register and the monthly staff attendance report.",
    module: "Members",
  },
  "attendance.mark": {
    label: "Take attendance",
    description:
      "Take and correct the attendance register for the groups this applies to (Attendance module).",
    module: "Teaching",
  },
  "attendance.view": {
    label: "See attendance",
    description:
      "See attendance registers and reports for the groups this applies to.",
    module: "Teaching",
  },
  "feedback_rounds.manage": {
    label: "Run feedback rounds",
    description:
      "Open feedback rounds where students rate the teachers of their subjects, and see every teacher's results (never who answered).",
    module: "Teaching",
  },
  "reports.view": {
    label: "See reports",
    description:
      "Activity, assignment results and teaching progress for the groups this applies to.",
    module: "Reports",
  },
  "org.members.import": {
    label: "Import members",
    description: "Add many people at once from a CSV file.",
    module: "Members",
  },
  "org.audit.view": {
    label: "Activity log",
    description: "See who changed members, roles and settings, and when.",
    module: "Structure",
  },
  "assignments.create": {
    label: "Create assignments",
    description: "Make new assignments and exams.",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "assignments.edit": {
    label: "Edit assignments",
    description: "Change assignments and exams that already exist.",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "assignments.publish": {
    label: "Publish assignments",
    description:
      "Make an assignment or exam visible to students (or hide it again).",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "assignments.delete": {
    label: "Delete assignments",
    description: "Remove assignments and exams.",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "assignments.extend": {
    label: "Give more time",
    description: "Extend a student's due time or reopen problems for them.",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "assignments.grade": {
    label: "Grade & feedback",
    description:
      "Mark answers and projects, comment on code, and release results.",
    module: "Teaching",
    parent: "assignments.manage",
  },
  "contests.create": {
    label: "Create contests",
    description: "Make new contests.",
    module: "Teaching",
    parent: "contests.manage",
  },
  "contests.edit": {
    label: "Edit contests",
    description: "Change contests that already exist.",
    module: "Teaching",
    parent: "contests.manage",
  },
  "contests.delete": {
    label: "Delete contests",
    description: "Remove contests.",
    module: "Teaching",
    parent: "contests.manage",
  },
  "contests.grade": {
    label: "Grade contests",
    description: "Mark contest quiz answers.",
    module: "Teaching",
    parent: "contests.manage",
  },
  "problems.create": {
    label: "Create problems & questions",
    description: "Make new problems and bank questions.",
    module: "Teaching",
    parent: "problems.manage",
  },
  "problems.edit": {
    label: "Edit problems & questions",
    description:
      "Change problems and questions that already exist, and import them.",
    module: "Teaching",
    parent: "problems.manage",
  },
  "problems.publish": {
    label: "Publish problems",
    description: "Publish a problem to the library (or unpublish it).",
    module: "Teaching",
    parent: "problems.manage",
  },
  "problems.delete": {
    label: "Delete problems & questions",
    description: "Remove problems and questions.",
    module: "Teaching",
    parent: "problems.manage",
  },
  "notices.create": {
    label: "Post notices",
    description: "Post notices members see on the organization's page.",
    module: "Teaching",
    parent: "notices.manage",
  },
  "notices.delete": {
    label: "Remove notices",
    description: "Take down notices.",
    module: "Teaching",
    parent: "notices.manage",
  },
  "org.members.groups": {
    label: "Change members' groups",
    description: "Move members between groups.",
    module: "Members",
    parent: "org.members.manage",
  },
  "org.members.remove": {
    label: "Remove members",
    description: "Remove members from the organization.",
    module: "Members",
    parent: "org.members.manage",
  },
  "org.groups.create": {
    label: "Create groups",
    description: "Add branches, batches or teams.",
    module: "Structure",
    parent: "org.groups.manage",
  },
  "org.groups.edit": {
    label: "Rename groups",
    description: "Rename groups and change where they sit.",
    module: "Structure",
    parent: "org.groups.manage",
  },
  "org.groups.delete": {
    label: "Delete groups",
    description: "Remove groups.",
    module: "Structure",
    parent: "org.groups.manage",
  },
  "org.settings.lms": {
    label: "Connect an LMS",
    description:
      "Connect Moodle, Canvas or another LMS and link its courses to classes.",
    module: "Structure",
    parent: "org.settings.manage",
  },
  "org.outcomes.manage": {
    label: "Course outcomes",
    description: "Edit the program and course outcomes and attainment rules.",
    module: "Structure",
    parent: "org.settings.manage",
  },
  "org.members.approve": {
    label: "Approve requests",
    description:
      "Approve or decline requests to join, without creating invite links.",
    module: "Members",
    parent: "org.members.invite",
  },
  "org.notifications.manage": {
    label: "Manage notifications",
    description:
      "Choose which notifications the organization sends its members, within what the platform allows.",
    module: "Structure",
    parent: "org.settings.manage",
  },
  "subjects.create": {
    label: "Add subjects",
    description: "Add subjects to the organization's list.",
    module: "Teaching",
    parent: "subjects.manage",
  },
  "subjects.edit": {
    label: "Edit subjects",
    description: "Rename subjects and change their code or description.",
    module: "Teaching",
    parent: "subjects.manage",
  },
  "subjects.delete": {
    label: "Delete subjects",
    description: "Remove subjects, and every class's use of them.",
    module: "Teaching",
    parent: "subjects.manage",
  },
  "subjects.assign": {
    label: "Assign subjects to classes",
    description:
      "Choose which classes take a subject and who teaches it there, for the groups this applies to.",
    module: "Teaching",
    parent: "subjects.manage",
  },
  "timetable.periods": {
    label: "Set periods and days",
    description: "Set the organization's periods (times, breaks) and school days.",
    module: "Teaching",
    parent: "timetable.manage",
  },
  "timetable.edit": {
    label: "Edit class timetables",
    description: "Fill in the weekly timetable of the classes this applies to.",
    module: "Teaching",
    parent: "timetable.manage",
  },
  "parents.view": {
    label: "See parents",
    description: "See the parents linked to the students of the groups this applies to.",
    module: "Members",
    parent: "parents.manage",
  },
  "parents.link": {
    label: "Link and unlink parents",
    description: "Link parents to students of the groups this applies to, one at a time or from a list, and remove links.",
    module: "Members",
    parent: "parents.manage",
  },
  "library.catalog": {
    label: "Keep the catalog",
    description: "Add, edit and remove books and their copies, and set loan rules.",
    module: "Campus",
    parent: "library.manage",
  },
  "library.lend": {
    label: "Lend and take back books",
    description: "Issue books to members, take them back, renew them and mark them lost.",
    module: "Campus",
    parent: "library.manage",
  },
  "transport.routes": {
    label: "Set routes and stops",
    description: "Add and change routes, their vehicle, driver, seats and stops.",
    module: "Campus",
    parent: "transport.manage",
  },
  "transport.assign": {
    label: "Assign riders",
    description: "Put the members of the groups this applies to on a route and stop, or take them off.",
    module: "Campus",
    parent: "transport.manage",
  },
  "hostel.rooms": {
    label: "Set hostels, rooms and beds",
    description: "Add and change hostels, their wardens, rooms and the beds in each.",
    module: "Campus",
    parent: "hostel.manage",
  },
  "hostel.allot": {
    label: "Allot beds",
    description: "Give the members of the groups this applies to a bed, move them, or move them out.",
    module: "Campus",
    parent: "hostel.manage",
  },
  "students.view": {
    label: "See student records",
    description: "See the records of the students of the groups this applies to, personal details included.",
    module: "Members",
    parent: "students.manage",
  },
  "students.edit": {
    label: "Add and edit students",
    description: "Add students (with or without a sign-in), edit their records, and place, move or withdraw them in the groups this applies to.",
    module: "Members",
    parent: "students.manage",
  },
  "students.years": {
    label: "Academic years",
    description: "Add and edit the organization's academic years and choose the current one, which moves every student to that year's class.",
    module: "Members",
    parent: "students.manage",
  },
  "exams.setup": {
    label: "Set up exams",
    description:
      "Add and edit exams and their papers, set the grading scale, and publish results to students and parents.",
    module: "Teaching",
    parent: "exams.manage",
  },
  "exams.marks": {
    label: "Enter marks",
    description:
      "Enter and correct marks in every subject of the groups this applies to (for an exam cell or a class teacher). Subject teachers can always enter marks for their own subjects.",
    module: "Teaching",
    parent: "exams.manage",
  },
  "exams.remarks": {
    label: "Write remarks",
    description:
      "Write the overall report card remarks for students of the groups this applies to (for a coordinator or principal). Class teachers can always write them for their own class.",
    module: "Teaching",
    parent: "exams.manage",
  },
  "exams.view": {
    label: "See results",
    description: "See marks, results and report cards of the students of the groups this applies to.",
    module: "Teaching",
    parent: "exams.manage",
  },
  "leave.students": {
    label: "Approve student leave",
    description:
      "Approve or refuse leave for students of the groups this applies to. Class teachers can always decide for their own class.",
    module: "Members",
    parent: "leave.manage",
  },
  "leave.staff": {
    label: "Approve staff leave",
    description:
      "Approve or refuse staff leave, see everyone's balances, and set the kinds of leave and how many days a year each allows.",
    module: "Members",
    parent: "leave.manage",
  },
  "university.colleges": {
    label: "Affiliate colleges",
    description: "Approve or refuse colleges asking to affiliate, give each its college code, and end an affiliation.",
    module: "University",
    parent: "university.manage",
  },
  "university.syllabus": {
    label: "Set the syllabus",
    description: "Programs, semesters and their courses with credits and marks, which affiliated colleges adopt.",
    module: "University",
    parent: "university.manage",
  },
  "university.registrations": {
    label: "Register students",
    description: "Approve the students colleges register, and number them.",
    module: "University",
    parent: "university.manage",
  },
  "university.exams": {
    label: "Run university exams",
    description: "University exams for each program and semester, external marks, results and publishing them.",
    module: "University",
    parent: "university.manage",
  },
  "university.share": {
    label: "Share content with colleges",
    description: "Share the university's own problems, questions, courses and templates with every affiliated college.",
    module: "University",
    parent: "university.manage",
  },
  "university.view": {
    label: "See colleges",
    description: "Each affiliated college's students, registrations, attendance figures, marks and results. Never their fees, parents or staff.",
    module: "University",
    parent: "university.manage",
  },
  "placement.drives": {
    label: "Run drives",
    description:
      "Companies, drives and their eligibility, rounds and shortlists, offers, and exports for recruiters. Organization-wide.",
    module: "Placements",
    parent: "placement.manage",
  },
  "placement.view": {
    label: "See placements",
    description: "Drives, applicants and the placement record, read only. Organization-wide.",
    module: "Placements",
    parent: "placement.manage",
  },
  "payroll.prepare": {
    label: "Prepare payroll",
    description:
      "Salary structures, each staff member's pay, and preparing a month (adjusting its lines). Organization-wide.",
    module: "Payroll",
    parent: "payroll.manage",
  },
  "payroll.approve": {
    label: "Approve payroll",
    description:
      "Approve a month someone else prepared: it locks, payslips go out and the bank file is ready. Organization-wide.",
    module: "Payroll",
    parent: "payroll.manage",
  },
  "payroll.view": {
    label: "See payroll",
    description: "Every month's run, the registers and the summaries, read only. Organization-wide.",
    module: "Payroll",
    parent: "payroll.manage",
  },
  "alumni.view": {
    label: "See the alumni register",
    description:
      "Every alumnus, listed or not, with contact details, the figures and the register's CSV. Organization-wide.",
    module: "Alumni",
    parent: "alumni.manage",
  },
  "alumni.posts": {
    label: "Alumni notices and events",
    description:
      "Post notices and events to alumni, and hide anyone's post. Organization-wide.",
    module: "Alumni",
    parent: "alumni.manage",
  },
  "alumni.add": {
    label: "Add alumni",
    description: "Add older graduates one at a time or from a list. Organization-wide.",
    module: "Alumni",
    parent: "alumni.manage",
  },
  "research.verify": {
    label: "Verify research records",
    description:
      "Verify or return any record, edit it, and refresh citation counts. Organization-wide.",
    module: "Research",
    parent: "research.manage",
  },
  "research.view": {
    label: "See research records",
    description: "Every faculty member's records and the figures, read only. Organization-wide.",
    module: "Research",
    parent: "research.manage",
  },
  "accreditation.view": {
    label: "See the NIRF and NAAC data",
    description:
      "The tables, what's missing, and the CSV and PDF downloads, read only. Organization-wide.",
    module: "Accreditation",
    parent: "accreditation.manage",
  },
  "accreditation.programs": {
    label: "Set programs and intakes",
    description:
      "Which classes are programs, their level and duration, and each year's sanctioned intake. Organization-wide.",
    module: "Accreditation",
    parent: "accreditation.manage",
  },
  "fees.setup": {
    label: "Set up fees",
    description:
      "Fee heads, each year's fee plans, receipt numbering and online payments. Organization-wide.",
    module: "Fees",
    parent: "fees.manage",
  },
  "fees.collect": {
    label: "Collect fees",
    description:
      "Record payments at the counter for students of the groups this applies to, print receipts, and cancel one with a reason.",
    module: "Fees",
    parent: "fees.manage",
  },
  "fees.concede": {
    label: "Give concessions",
    description:
      "Give and remove scholarships and concessions for students of the groups this applies to.",
    module: "Fees",
    parent: "fees.manage",
  },
  "fees.view": {
    label: "See fees",
    description:
      "See the fees, payments and dues of students of the groups this applies to, and the fee reports.",
    module: "Fees",
    parent: "fees.manage",
  },
  "org.members.assign_roles": {
    label: "Assign roles",
    description:
      "Give people roles and take them away, without editing the roles themselves.",
    module: "Structure",
    parent: "org.roles.manage",
  },
} as const

export type Permission = keyof typeof PERMISSIONS
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[]

/** A permission's parent, or null. Children grant nothing their parent doesn't also grant. */
export function parentPermission(permission: Permission): Permission | null {
  const entry = PERMISSIONS[permission] as { parent?: Permission }
  return entry.parent ?? null
}

/** A permission and every ancestor above it (closest first): holding any of these grants it. */
export function permissionWithAncestors(permission: Permission): Permission[] {
  const chain: Permission[] = [permission]
  for (let p = parentPermission(permission); p; p = parentPermission(p)) {
    chain.push(p)
  }
  return chain
}

/** Whether a set of held permission keys grants `permission` (directly or via an ancestor). */
export function grantsPermission(
  held: readonly string[],
  permission: Permission
): boolean {
  return permissionWithAncestors(permission).some((p) => held.includes(p))
}

/**
 * Whether held keys include `root` or any finer action beneath it. Use it to tell whether
 * someone does a job at all (e.g. "touches assignments": the parent or any of create, edit,
 * grade...), rather than whether they have one exact permission.
 */
export function grantsAnyUnder(
  held: readonly string[],
  root: Permission
): boolean {
  return held.some(
    (p) => isPermission(p) && permissionWithAncestors(p).includes(root)
  )
}

export const isPermission = (value: string): value is Permission =>
  value in PERMISSIONS

/** The roles every organization starts with. They can't be deleted or renamed. */
export const SYSTEM_ROLES = {
  owner: {
    name: "Owner",
    description:
      "Everything, including making others owners. Every organization keeps at least one.",
    permissions: PERMISSION_KEYS,
  },
  admin: {
    name: "Admin",
    description: "Everything except changing owners.",
    permissions: PERMISSION_KEYS,
  },
  teacher: {
    name: "Teacher",
    description:
      "Teaches the groups they're given: members, problems, assignments, contests, grades and notices.",
    permissions: [
      "org.members.view",
      "problems.manage",
      "assignments.manage",
      "contests.manage",
      "gradebook.view",
      "gradebook.export",
      "notices.manage",
      "events.manage",
      "teaching.log",
      "reports.view",
      "attendance.mark",
      "attendance.view",
      "parents.view",
      "students.view",
      "exams.view",
    ] as Permission[],
  },
  member: {
    name: "Member",
    description: "Belongs to the organization. No management access.",
    permissions: [] as Permission[],
  },
} as const

export type SystemRoleKey = keyof typeof SYSTEM_ROLES

/** One role given to one person, either across the organization or within one group. */
export interface Grant {
  permissions: readonly string[]
  /** null: the whole organization. Otherwise the group and everything under it. */
  groupId: string | null
}

/**
 * Whether these grants allow an action.
 * `targetGroups` is the group the action is about followed by its ancestors, or null for
 * an action about the whole organization, which only an organization-wide grant allows.
 */
export function allows(
  grants: readonly Grant[],
  permission: Permission,
  targetGroups: readonly string[] | null = null
): boolean {
  return grants.some(
    (grant) =>
      grantsPermission(grant.permissions, permission) &&
      (grant.groupId === null ||
        (targetGroups !== null && targetGroups.includes(grant.groupId)))
  )
}

/** Group ids from one group up to the top, using a parent lookup. Stops on cycles. */
export function ancestry(
  groupId: string,
  parentOf: (id: string) => string | null | undefined
): string[] {
  const chain: string[] = []
  let current: string | null | undefined = groupId
  while (current && !chain.includes(current)) {
    chain.push(current)
    current = parentOf(current)
  }
  return chain
}

/** Whether an email's domain is one of the organization's, for joining automatically. */
export function domainMatches(email: string, domains: readonly string[]) {
  const domain = email.toLowerCase().split("@")[1] ?? ""
  return domains.some((allowed) => {
    const d = allowed.toLowerCase().replace(/^@/, "")
    return domain === d || domain.endsWith("." + d)
  })
}

/**
 * Who content is for: conditions that must all hold, each met by being in any one of its
 * groups (or a group inside one). [[3rd Year], [CAC]] is third-year students who also take
 * CAC. No conditions means everyone in the organization.
 */
export type Audience = readonly (readonly string[])[]

/** Every group an audience mentions, for checking they belong to the organization. */
export const audienceGroups = (audience: Audience) => [
  ...new Set(audience.flat()),
]

/**
 * Whether grants allow acting on content for this audience. Everyone it reaches is inside
 * every condition, so covering all groups of any one condition is enough. Content for the
 * whole organization needs an organization-wide grant.
 */
export function allowsFor(
  grants: readonly Grant[],
  permission: Permission,
  audience: Audience,
  chainOf: (groupId: string) => string[]
): boolean {
  const conditions = audience.filter((c) => c.length > 0)
  if (conditions.length === 0) return allows(grants, permission, null)
  return conditions.some((condition) =>
    condition.every((id) => allows(grants, permission, chainOf(id)))
  )
}

/** Whether someone in these groups meets every condition of the audience. */
export function inAudience(
  memberGroups: readonly string[],
  audience: Audience,
  chainOf: (groupId: string) => string[]
): boolean {
  const reach = new Set(memberGroups.flatMap(chainOf))
  return audience.every(
    (condition) =>
      condition.length === 0 || condition.some((id) => reach.has(id))
  )
}

/**
 * What "See inside organizations" (a platform permission) grants in every organization:
 * the read-only permissions, so support and auditors can look without changing anything.
 */
export const ORG_VIEW_PERMISSIONS: Permission[] = [
  "org.members.view",
  "students.view",
  "parents.view",
  "gradebook.view",
  "attendance.view",
  "staff_attendance.view",
  "exams.view",
  "reports.view",
  "org.audit.view",
]
