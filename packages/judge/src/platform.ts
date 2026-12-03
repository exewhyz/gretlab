/*
 * The platform's own staff: who may run the platform dashboard and what they may do.
 * Like organizations' roles (permissions.ts): a fixed list of permissions, built-in roles
 * that can't be changed, and custom roles made from the list.
 */

export const PLATFORM_PERMISSIONS = {
  "platform.library.manage": {
    label: "Manage the library",
    description:
      "The library's own problems and questions: create, edit, publish and delete (and units, the daily challenge, study plans and notices). Grant this, or the finer actions under it.",
    module: "Content",
  },
  "platform.library.share": {
    label: "Share content",
    description:
      "Allot the library's content to colleges, and decide which colleges see it.",
    module: "Content",
  },
  "platform.work.manage": {
    label: "Set work",
    description:
      "The platform's assignments, exams and contests: create, edit, publish, delete, extend and grade. Grant this, or the finer actions under it.",
    module: "Teaching",
  },
  "platform.gradebook.view": {
    label: "See grades",
    description:
      "See gradebooks and students' code for the platform's assignments.",
    module: "Teaching",
  },
  "platform.submissions.view": {
    label: "See submissions",
    description: "See every submission and run plagiarism checks.",
    module: "Teaching",
  },
  "platform.orgs.manage": {
    label: "Manage organizations",
    description:
      "Create schools, colleges and other organizations and name their owners, approve sign-ups, and suspend or reactivate them. Grant this, or the finer actions under it.",
    module: "Platform",
  },
  "platform.orgs.act": {
    label: "Act in organizations",
    description:
      "Do anything an organization's admin can, in every organization, joined or not: people, classes, grades, attendance, leave, settings. Recorded in each organization's activity log as platform support.",
    module: "Platform",
  },
  "platform.orgs.view": {
    label: "See inside organizations",
    description:
      "Read-only, in every organization: its people, classes, grades, attendance, records, results, reports and activity log. No changes.",
    module: "Platform",
  },
  "platform.kinds.manage": {
    label: "Manage organization kinds",
    description:
      "Decide, for each kind of organization (school, college, cohort…), which modules are off, optional, or on from the start. Applies to every organization of that kind at once.",
    module: "Platform",
  },
  "platform.monitoring.view": {
    label: "See monitoring",
    description:
      "The platform's health in one place: the judging queue, judges, email and webhooks, and what's wrong right now. Read-only.",
    module: "Platform",
  },
  "platform.monitoring.alerts": {
    label: "Get monitoring alerts",
    description:
      "An email when something on Monitoring goes wrong (no judge online, code waiting, email failing, a judge machine that won't set up, the month's cost past its limit), and another when it's fixed.",
    module: "Platform",
  },
  "platform.billing.manage": {
    label: "Manage plans and billing",
    description:
      "Feature prices and ready-made plans, every organization's plan and payments, and setting a plan by hand (custom deals, pilots).",
    module: "Platform",
  },
  "platform.referrals.manage": {
    label: "Manage referrals",
    description:
      "Creator links and campaign coupons, every referral and what each referrer is owed, marking payouts paid, and the referral settings.",
    module: "Platform",
  },
  "platform.costs.view": {
    label: "See costs",
    description:
      "What judge machines started from the dashboard cost this month, by organization, and a forecast to the month's end.",
    module: "Platform",
  },
  "platform.judges.manage": {
    label: "Manage judges",
    description:
      "The machines that run students' code: see them, start more for everyone or for one organization, stop them, and set their size and how many may run. Grant this, or the finer actions under it.",
    module: "Platform",
  },
  "platform.judges.view": {
    label: "See judges",
    description:
      "The judge machines, which pool each serves, and how each one's start-up is going.",
    module: "Platform",
    parent: "platform.judges.manage",
  },
  "platform.judges.start": {
    label: "Start judges",
    description:
      "Start a judge machine for everyone or for one organization. Each costs money while it runs.",
    module: "Platform",
    parent: "platform.judges.manage",
  },
  "platform.judges.stop": {
    label: "Stop judges",
    description:
      "Stop a judge machine: it finishes the work it has, takes no more, then shuts down.",
    module: "Platform",
    parent: "platform.judges.manage",
  },
  "platform.judges.settings": {
    label: "Judge settings",
    description:
      "The machine size new judges get, and how many may run at once.",
    module: "Platform",
    parent: "platform.judges.manage",
  },
  "platform.users.manage": {
    label: "Manage users",
    description: "See accounts, block and unblock them.",
    module: "Platform",
  },
  "platform.settings.manage": {
    label: "Platform settings",
    description:
      "The site's own settings: features and limits. Grant this, or the finer actions under it (languages, notifications).",
    module: "Platform",
  },
  "platform.roles.manage": {
    label: "Manage staff and roles",
    description:
      'Create and edit platform roles, and give them to people. Grant this, or just "Assign staff roles" under it.',
    module: "Platform",
  },
  "platform.audit.view": {
    label: "See the activity log",
    description: "See who changed what on the platform.",
    module: "Platform",
  },
  "platform.library.create": {
    label: "Create problems & questions",
    description: "Make new library problems and bank questions.",
    module: "Content",
    parent: "platform.library.manage",
  },
  "platform.library.edit": {
    label: "Edit problems & questions",
    description: "Change library problems and questions, and import them.",
    module: "Content",
    parent: "platform.library.manage",
  },
  "platform.library.delete": {
    label: "Delete problems & questions",
    description: "Remove library problems and questions.",
    module: "Content",
    parent: "platform.library.manage",
  },
  "platform.work.create": {
    label: "Create work",
    description: "Make new platform assignments, exams and contests.",
    module: "Teaching",
    parent: "platform.work.manage",
  },
  "platform.work.edit": {
    label: "Edit work",
    description: "Change platform assignments, exams and contests.",
    module: "Teaching",
    parent: "platform.work.manage",
  },
  "platform.work.delete": {
    label: "Delete work",
    description: "Remove platform assignments, exams and contests.",
    module: "Teaching",
    parent: "platform.work.manage",
  },
  "platform.work.extend": {
    label: "Give more time",
    description: "Extend a student's due time on platform work.",
    module: "Teaching",
    parent: "platform.work.manage",
  },
  "platform.work.grade": {
    label: "Grade & feedback",
    description:
      "Mark answers and projects, comment on code, and release results for platform work.",
    module: "Teaching",
    parent: "platform.work.manage",
  },
  "platform.orgs.create": {
    label: "Create organizations",
    description:
      "Add a school, college or other organization and name its first owner.",
    module: "Platform",
    parent: "platform.orgs.manage",
  },
  "platform.orgs.suspend": {
    label: "Suspend organizations",
    description:
      "Suspend an organization, bring it back, or approve one that signed up.",
    module: "Platform",
    parent: "platform.orgs.manage",
  },
  "platform.roles.assign": {
    label: "Assign staff roles",
    description:
      "Give platform roles to people and take them away, without editing the roles themselves.",
    module: "Platform",
    parent: "platform.roles.manage",
  },
  "platform.languages.manage": {
    label: "Manage languages",
    description: "Turn programming languages on or off and tune their limits.",
    module: "Platform",
    parent: "platform.settings.manage",
  },
  "platform.notifications.manage": {
    label: "Manage notifications",
    description: "Choose which notifications the whole site may send.",
    module: "Platform",
    parent: "platform.settings.manage",
  },
  "platform.solutions.moderate": {
    label: "Moderate solution posts",
    description:
      "See reported solution posts and comments, and hide or show them again. Hiding is logged.",
    module: "Platform",
  },
  "platform.messaging.manage": {
    label: "Manage text messages",
    description:
      "GretLab's SMS and WhatsApp account: switching it on, the wording of each message, the monthly allowance per student, and what each organization sends.",
    module: "Platform",
  },
  "platform.payroll.manage": {
    label: "Manage payroll rules",
    description:
      "The PF, ESI, income tax and professional tax rates every organization's payroll uses, by financial year, and marking a year checked.",
    module: "Platform",
  },
  "platform.feedback.manage": {
    label: "Manage feedback forms",
    description:
      "Edit the feedback form every new feedback round starts with, and open, change and read the results of feedback rounds in any organization (never who answered).",
    module: "Platform",
  },
  "platform.emails.manage": {
    label: "Manage email templates",
    description:
      "Edit the wording of every email the site sends (sign-up, password reset, codes, notifications, summaries) and their shared footer, preview them and send tests.",
    module: "Platform",
    parent: "platform.settings.manage",
  },
} as const

export type PlatformPermission = keyof typeof PLATFORM_PERMISSIONS
export const PLATFORM_PERMISSION_KEYS = Object.keys(
  PLATFORM_PERMISSIONS
) as PlatformPermission[]
export const isPlatformPermission = (
  value: string
): value is PlatformPermission => value in PLATFORM_PERMISSIONS

/** A platform permission's parent, or null. */
export function platformParent(
  permission: PlatformPermission
): PlatformPermission | null {
  const entry = PLATFORM_PERMISSIONS[permission] as {
    parent?: PlatformPermission
  }
  return entry.parent ?? null
}

/** A platform permission and every ancestor above it (closest first). */
export function platformWithAncestors(
  permission: PlatformPermission
): PlatformPermission[] {
  const chain: PlatformPermission[] = [permission]
  for (let p = platformParent(permission); p; p = platformParent(p))
    chain.push(p)
  return chain
}

/** Whether held platform keys grant `permission`, directly or through an ancestor. */
export function grantsPlatformPermission(
  held: readonly string[],
  permission: PlatformPermission
): boolean {
  return platformWithAncestors(permission).some((p) => held.includes(p))
}

/** Held platform keys plus every finer action they grant, for showing the right UI. */
export function expandPlatformPermissions(
  held: readonly string[]
): PlatformPermission[] {
  return PLATFORM_PERMISSION_KEYS.filter((p) =>
    grantsPlatformPermission(held, p)
  )
}

/** Built-in platform roles. They can't be edited or deleted. */
export const PLATFORM_ROLES = {
  owner: {
    name: "Owner",
    description:
      "Everything, including making others owners. The platform keeps at least one.",
    permissions: PLATFORM_PERMISSION_KEYS,
  },
  content_admin: {
    name: "Content admin",
    description:
      "The library, sharing it, and the platform's assignments, contests and grades.",
    permissions: [
      "platform.library.manage",
      "platform.library.share",
      "platform.work.manage",
      "platform.gradebook.view",
      "platform.submissions.view",
      "platform.solutions.moderate",
    ] as PlatformPermission[],
  },
  reviewer: {
    name: "Reviewer",
    description: "Looks, doesn't change: grades and submissions.",
    permissions: [
      "platform.gradebook.view",
      "platform.submissions.view",
    ] as PlatformPermission[],
  },
  orgs_manager: {
    name: "Organizations manager",
    description:
      "Onboards and runs organizations: creates, suspends and approves them, and decides what each kind of organization gets.",
    permissions: [
      "platform.orgs.manage",
      "platform.orgs.act",
      "platform.kinds.manage",
      "platform.audit.view",
    ] as PlatformPermission[],
  },
  communications: {
    name: "Communications",
    description:
      "What the site says to people: email wording and which notifications go out.",
    permissions: [
      "platform.emails.manage",
      "platform.notifications.manage",
    ] as PlatformPermission[],
  },
  content_editor: {
    name: "Content editor",
    description:
      "Writes and edits the library's problems and questions, without publishing or deleting them, or sharing.",
    permissions: [
      "platform.library.create",
      "platform.library.edit",
    ] as PlatformPermission[],
  },
  auditor: {
    name: "Auditor",
    description:
      "Looks, never changes: the activity log, submissions and grades, for reviews and compliance.",
    permissions: [
      "platform.audit.view",
      "platform.submissions.view",
      "platform.gradebook.view",
      "platform.orgs.view",
      "platform.monitoring.view",
    ] as PlatformPermission[],
  },
  support: {
    name: "Support",
    description:
      "Helps people: accounts, organizations, submissions and the activity log.",
    permissions: [
      "platform.users.manage",
      "platform.orgs.manage",
      "platform.orgs.act",
      "platform.submissions.view",
      "platform.audit.view",
      "platform.monitoring.view",
    ] as PlatformPermission[],
  },
} as const

export type PlatformRoleKey = keyof typeof PLATFORM_ROLES
export const isPlatformRoleKey = (value: string): value is PlatformRoleKey =>
  value in PLATFORM_ROLES

/**
 * Whether someone holding `held` may give a role with `wanted`: never more than they
 * hold, and only owners make owners.
 */
export function mayGrantPlatformRole(
  held: readonly PlatformPermission[],
  wanted: readonly PlatformPermission[],
  wantedIsOwner: boolean,
  holderIsOwner: boolean
) {
  if (wantedIsOwner && !holderIsOwner) return false
  return wanted.every((p) => held.includes(p))
}
