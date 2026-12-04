---
title: Changelog
description: What's new in GretLab, newest first.
---

What changed for the people using GretLab, newest first. Fixes and changes that don't show to anyone
aren't listed.

## 5 December 2026

### The library opens at once at any size

- The Library page (Dashboard › Library, Manage › Library) now loads a page at a time and
  searches and filters on the server, so a library of thousands of problems opens straight away.

### Payroll: gratuity and statutory bonus

- **Gratuity:** worked out when someone leaves, retires or dies, from their joining date and basic
  and DA, and added to their last month, tax-free up to the limit. Year end shows the gratuity
  everyone has earned so far, for the accounts.
- **Statutory bonus**, for organizations the Payment of Bonus Act covers (switch it on in the
  payroll settings): each person's bonus for a year at your percent, added to a month.

### Payroll: year end

- Each approved month gives the **PF ECR file** for EPFO's upload.
- **Payroll › Year end**: each person's **Form 16 Part B**, and each quarter's **24Q data**
  (deductees, and the year's salary details with the fourth quarter) for NSDL's return software.
  Staff download their own Form 16 from My payslips. Set your TAN and PAN in the payroll settings.

## 4 December 2026

### Fees: dues at any size

- The Dues and defaulters report now opens at once for any number of students, pages and
  searches, and says when dues were last worked out (every night, and at once for a student who
  pays). **Refresh now** works everyone out again.

### Payroll: pay earlier in the year

- Staff pay can carry taxable pay and TDS from earlier in a financial year (months paid before
  payroll moved to GretLab, or a previous employer's). It counts toward that year's tax, so an
  organization starting payroll mid-year deducts the right TDS.

### University oversight: placements and NIRF

- A university's **Oversight** has two new tabs. **Placements** shows each affiliated college's
  placement results for a passing-out year, counting its students registered with the
  university; a college's page shows each registered student's placement.
- **NIRF** shows each college's figures for its current academic year: students, faculty,
  students per faculty, faculty with a PhD, graduating in time and pass percentage. Both download
  as CSV. See [Universities](/features/assessment/universities/).

### Alumni

- Graduates join an alumni register on their own when they're marked graduated (switch on
  **Alumni** in Settings › Modules); the office adds older batches from a list.
- Alumni keep a profile (work, city, higher studies) and choose whether other alumni and
  current students can find them in the directory, and whether to show their email and phone.
- The alumni office posts notices and events; alumni post jobs and internships, and current
  students say they're interested. Figures, a CSV of the register and NAAC's alumni metrics
  come with it. See [Alumni](/features/people/alumni/).

### Staff payroll

- Pay your staff from GretLab (switch on **Payroll** in Settings › Modules): salary
  structures, each person's pay, and a month worked out with PF, ESI, professional tax by state
  and income tax deducted month by month under each person's regime.
- Unpaid leave and absences reduce pay; any line can be adjusted with a reason. A month is
  prepared by one person and approved by another, which locks it.
- After approval, staff find their payslips under **My payslips**, and the office downloads the
  bank transfer file, the salary register and the PF, ESI, professional tax and TDS summaries.
  See [Staff payroll](/features/campus/payroll/).

## 3 December 2026

### Research records

- Teachers keep their publications, patents, funded projects, consultancy and PhD scholars
  under **My research** (switch on **Research records** in Settings › Modules). A DOI fills in
  a publication's details from OpenAlex or Crossref; colleagues are added as co-authors.
- A research cell (a suggested **Research coordinator** role) verifies each record or returns it
  with a note, refreshes citation counts, and downloads the list.
- Verified records count in the NIRF and NAAC data: research and professional practice for
  NIRF, criterion 3 for NAAC, and both in the PDF pack. See
  [Research records](/features/assessment/research/).

### NIRF and NAAC data

- Colleges and universities can lay out a year's figures the way NIRF and NAAC ask for them
  (switch on **NIRF and NAAC** in Settings › Modules): student strength by program, graduation
  outcomes, faculty, results, and twelve NAAC metrics from enrolment to student satisfaction.
  A suggested **IQAC coordinator** role runs it.
- Mark which classes are programs and set each year's sanctioned intake. Student records gain a
  category and home state (also in the import), staff details a qualification, experience and
  terms, and placement profiles whether a student is going on to higher studies.
- **What's missing** says what can't be counted yet; each table downloads as CSV, and the whole
  year as a PDF. See [NIRF and NAAC data](/features/assessment/accreditation/).

### The placement cell

- Colleges and universities run campus placements in GretLab (switch on **Placements** in
  Settings › Modules): companies, drives with who may apply (classes, passing-out year, minimum
  CGPA, backlogs), and rounds. A suggested **Placement officer** role runs it.
- Students see open drives for their class under **Placements**, with whether they're eligible
  and why not (CGPA and backlogs come from their published results), keep a profile with a
  résumé link and skills, apply, and accept or decline offers. They're told when a drive they're
  eligible for opens, and at every round.
- A drive's coding round is a GretLab contest only its applicants at that round can open; a
  cut-off moves the top on. Interviews are marked on the page or from the company's list.
- **Download for the recruiter** gives a spreadsheet of applicants (phone numbers only if you
  tick them), and the **Record** tab shows each passing-out year's placed share and packages by
  branch and company. See [Placement cell](/features/assessment/placements/).

### SMS and WhatsApp

- Students and parents can get some news by SMS or WhatsApp: a child's absence, fees, marks and
  results, leave decisions, class notices, admission updates and event changes. They add their
  own number under Notification settings, confirm it with a code, and opt in; replying STOP
  turns it off.
- Each event is switched on for SMS and WhatsApp on the Notifications pages (off until then).
- An organization sends from GretLab's Twilio account (a plan feature, with a monthly allowance
  per student) or its own Twilio account, with its own registered wording, under Settings ›
  Text messages. See [SMS and WhatsApp](/features/communication/text-messages/).

## 27 November 2026

### Universities and affiliated colleges

- A new kind of organization, **University** (School › Department › Program, Semesters, credit
  grading), with its suggested roles: Vice chancellor, Registrar, Controller of examinations,
  Dean, Affiliation office and more.
- A college asks to affiliate under **Manage › University** by the university's address; the
  university approves it with a college code, or refuses, under **Manage › Affiliated colleges**,
  and either side can end it. Both are told, and every step is in both activity logs.
- A university shares its own problems, questions, courses and templates with its affiliated
  colleges (**Share with colleges** in its Library, Courses and Templates). Colleges find them in
  their library and pickers and can set them as work, only while they're affiliated.
- A university sets its common syllabus (**Syllabus**: each program's semesters, their courses with
  credits, internal and external marks and pass marks). An affiliated college puts a class on a
  semester (**Manage › University**) and the class takes those courses, kept in step with the
  university's names, codes and credits.
- Colleges register their students with the university (a whole class at once, or chosen students)
  for a program and an admission year; the university approves them under **Registrations** and
  gives each a number from the college code, the year and a sequence (FC120260001). The number shows
  on the student's record.
- University exams: a university sets an end-semester exam for a program's semester; affiliated
  colleges enter internal marks until the university closes them, and the university enters or
  imports the external marks. Published results (each course's grade, the semester's SGPA and the
  CGPA) show on students' report cards and in the PDF, and students and parents are told.
- **Affiliated colleges** is a plan feature for universities, with a ready-made University plan, and
  the docs have a page on [universities and affiliated colleges](/features/assessment/universities/).
  The privacy policy and terms say what an affiliated college's students share with their
  university.
- A university's **Oversight** page shows each affiliated college at a glance (registered students,
  attendance over 90 days, the latest results' pass rate, coding lab use) and opens a college's
  registered students with the same, never their fees, parents or staff.

### The college ERP with a coding lab

- GretLab now introduces itself as the college ERP with a coding lab built in, for colleges,
  universities and coaching institutes: the landing page, its questions, the docs and the
  description search engines show.
- The landing page's week switches between a college and a coaching institute, and the contact
  form asks whether you're a college, university or coaching institute.

### Fees

- Colleges, universities and coaching institutes can collect their fees in GretLab (switch on
  **Fees and payments** in Settings › Modules): fee heads with GST where it applies, yearly plans
  in instalments with late fines, concessions and scholarships, collecting at the counter (cash,
  cheque, DD, UPI, transfer) with numbered receipts, and cancelling one with a reason.
- Students and parents see what's due, download receipts and pay online, straight into the
  institution's own Razorpay account; reminders come before, on and after the due day.
- Fee reports: collection by day, mode, head and collector; dues and defaulters by class;
  concessions given; each as CSV.
- A new suggested role, Accountant, and Fees in plans (School, College and Coaching).

### Codes at checkout

- Plan and billing has an **Apply** button for a referral code or coupon: it shows the discount
  and the total before you pay, or why the code can't be used. One code at a time; **Remove** it to
  try another.
- Each coupon can be limited to new, existing or inactive organizations, and can combine with the
  discount an organization gets from its referral link, or replace it (Dashboard › Referrals).
- Invoices list each discount on its own line.

### Clearer pages

- Creating an organization (from the dashboard or by registering a school) says whether its web
  address is free while you type it, and waits for a free one before going on.
- The platform overview's share of accepted submissions was always shown as 0%; it's right now.
- Attendance bars on the school and teacher homes turn red below the 75% minimum, not below 85%.
- The school home's recent-days chart shows its bars at once.
- The platform overview's figures sit in one row, and its status reads green when healthy.
- Units, study plans and courses each say what they are and how they differ.
- A handed-in project shows the same way in a course as in an assignment.
- Reports: classes behind the syllabus and students with no recent work show in red, and an
  assignment nobody is set shows no average instead of 0%.
- The groups page is titled in your organization's own word (Batches, Classes, Teams).
- Assignment and contest forms: the level filter is no longer cut off, and a reason why browser
  grading can't be chosen no longer looks like an error.
- The problem library on a phone shows the problems on the first screen; topics scroll sideways.
- Dashboard › Submissions names each language ("Python 3.13"), and Dashboard › Settings gives
  long text such as the site description a box you can read whole.
- Dashboard › Organizations says when there are none (or none match) instead of showing an empty
  table.
- The editor's settings button has a proper icon, and "Reset to the starter code" reads as a menu
  item.
- The gradebook's student panel and Dashboard › Submissions name languages ("Python 3.13"); a
  class's syllabus shows its dates as dates ("1 Jan 2026"); line comments and a student's
  extension note are no longer outlined in orange.
- Attendance registers (students and staff) colour each mark by what it means: present green,
  absent red, late or half day ochre, excused or on leave grey, so a register reads at a glance.

## 26 November 2026

### Refer and earn

- Everyone has a referral link under **Account › Refer and earn**. An organization registered
  through it earns you 5% of each of its payments (before GST) for its first 3 months.
- The platform makes creator links for sponsored creators and campaign coupons with a discount,
  and pays out what's owed by hand from **Dashboard › Referrals**.
- Organizations can type a code when they pay for a plan; its discount shows on the invoice.

### Reuse your images

- The editor's image button now opens **Your images**: everything you've uploaded, newest first
  and searchable. Pick one to use it again, or upload a new one. The organization logo uses the
  same picker.

### Creating an organization, step by step

- Making an organization (from the dashboard) or registering a school now goes in short steps:
  the kind first, then the name and address, then the set-up, then a review to confirm before
  creating.

### A simpler module editor

- A course module now opens beside the outline in three tabs: **Details**, **Content** (readings
  and practice, in order) and **Checkpoints** (the marked quiz, lab and project), instead of one
  long form. Done says what's missing when it can't be pressed.

### Changing a plan, clearer

- A change that adds and removes is split: what you add (students, features) applies at once and
  is all you pay for; what you remove waits for renewal, and you keep it until then.
- Features your kind of organization can't use are no longer offered.
- Paying in two tabs can't charge twice for the same change, and a waiting change can be cancelled.
- The plan page is laid out afresh: your plan at a glance, the price beside the builder, and what
  changes now and at renewal before you pay.

### Fixes

- The problem library no longer fails to load on a day without a daily challenge.
- A problem's assignments are listed soonest due first.
- Code saved during a lab exam is told apart from code saved before it by the database's clock,
  the same clock the exam runs by.

### Suggestions in C, C++ and Java

- The editor now suggests as you type in C, C++ and Java, as it already did in Python and
  JavaScript: what a variable has after a dot (a vector's `push_back`, a Scanner's `nextInt`,
  `Math.max`, your own structs' fields), your own names, headers, imports, keywords and snippets.
  It runs in the browser, with nothing to install.

### JavaScript runs in the browser again

- Since the stricter browser security policy came in this morning, running JavaScript in the
  browser (where the server isn't used) failed with an error. It works again: only the
  JavaScript runner may evaluate code, the rest of the site still can't.

### Checker programs

- A problem can now be checked by a small program its author writes, for answers with many right
  forms (any shortest path, any valid order). It reads the test's input, the student's output and
  the expected answer, and says right, wrong, or partly right with a share of the points (shown as
  **Partially correct**).
- Students never see the checker's code; its messages show to staff, and to students on samples.

### Your logo and colour

- Organizations can set their own logo and brand colour under **Settings › Branding**. They show
  on the organization's pages (the sidebar, buttons and links), its public profile, its
  certificates, and its report cards, transfer certificates and ID cards.
- The colour is checked so it shows up on both the light and dark page.

### Watch how contest code was written

- Whoever runs a contest can open any cell of its leaderboard to play back how that contestant
  wrote the code during the contest, with their submissions on the timeline.
- Steps where a lot of code appeared at once are pointed out as probably pasted, in contests and
  in an assignment's Playback in the gradebook. Each replay is recorded in the activity log.

### Adding a passkey asks first

- With two-step verification already on, **Add a passkey** now asks you to confirm it's you
  before your device makes the passkey, instead of after (which left a passkey in your password
  manager that GretLab hadn't kept). If one is ever refused, GretLab tells your browser to forget
  it.

### A stricter browser security policy

- The site's Content-Security-Policy is now enforced: browsers only load scripts, frames and
  connections from GretLab and the services it uses (Razorpay, Google ads, the in-browser Python
  runner), which blocks a whole class of injected-script attacks. It ran in report-only mode first
  and blocked nothing on real traffic.

### Secrets stay hidden until you ask

- Backup codes, an authenticator app's setup key, new API keys and webhook secrets, your private
  calendar link and single sign-on's DNS proof are shown as dots until you press the eye button;
  Copy still copies them without showing them.
- With only a passkey, you can now make new backup codes (and remove a method) by confirming with
  your passkey; before, it asked for a code you didn't have. A passkey that doesn't work now says
  why instead of "Something went wrong".

### Colleges prove their own email domains

- For single sign-on, a college now verifies its email domains itself: add the domain, put the
  DNS record GretLab shows at your DNS host, and press Verify. No need to write to us.

### Passkeys, and a clearer Account page

- **Sign in with a passkey**: your fingerprint, face or screen lock (Face ID, Touch ID, Windows
  Hello, Android) or a security key. Add one under **Account › Security**. It signs you in on its
  own, works as your second step after a password, Google or your college, and confirms protected
  actions.
- **Account › Security and Profile are laid out like Google's and Clerk's account pages**: how you
  sign in (passkeys, password), two-step verification with every method listed and whether it's
  on, and where you're signed in. Profile is in sections (profile, contact, links, your
  organizations) with one save bar that stays in view while you have changes.

### Organizations can require two-factor sign-in

- Under **Manage › Settings › Two-factor sign-in**, require it of your staff or of everyone in
  your organization. People who haven't turned it on are asked to before anything else.

### Sign in with your college

- **Colleges can sign their students and staff in with their own accounts** (Microsoft 365,
  Google Workspace, Okta or any OpenID Connect provider): **Sign in with your college** on the
  sign-in page, and they become members as they do. Two-factor still applies. A college can
  require it for its email domains. GretLab confirms which domains a college owns first.
- Fixed: people who had reset their password were signed out again every time they opened GretLab
  from their LMS.

### Solution posts

- **Share how you solved a problem.** On a library problem you've solved, the new **Solutions**
  tab lets you share one of your accepted submissions with a write-up. Once you've solved it
  yourself, read other people's, vote the good ones up and comment; the author is told. Posts stay
  closed while a contest uses the problem and during exams.
- Readers can report a post; platform moderators see reported posts first and hide them.
- The plagiarism check now shows each student's email under their name, so two students with the
  same name can't be confused.

## 25 November 2026

### Contest ratings

- **Rated contests change your contest rating.** Everyone starts at 1500; finishing above people
  rated higher than you gains more. Your profile shows your rating, a chart over time and each
  rated contest, and a finished contest's leaderboard shows everyone's change.
- The platform's contests are rated; an organization's contest only when its **Rated** box is
  ticked. Virtual attempts never change a rating.

### Checking for copied code

- **Teachers can check their own assignments and contests for copied code** under Coding lab ›
  Plagiarism check, comparing only the students they grade.
- **Compare a pair side by side.** Both programs open next to each other with the stretches they
  share coloured and numbered, so you can see what matched before talking to the students. The
  platform's check has it too.

### How output is checked

- **Problems can accept more than one way of printing the answer.** In the problem editor, under
  **How output is checked**, tick what's allowed: numbers within a tolerance (so `0.3333333` and
  `3.333333E-1` both pass), lines in any order, spacing that doesn't matter, or upper and lower
  case counting as the same. Students see a line on the problem saying what's accepted. Import
  files take it as `"checker"`.

### Virtual contests

- **Take a past contest virtually.** On a contest that has ended, press **Take it virtually**:
  you get the same problems and time on your own clock, and the leaderboard shows everyone as
  they stood at the same minute of the real contest, with you among them. Once per contest, and
  not if you took part live. The official results never change.
- The contest page no longer runs wider than a phone's screen.

### Subtasks

- **Group a problem's tests into subtasks.** Give tests the same group name in the problem editor
  (or `"group"` in an import file): a group earns its points only when every test in it passes,
  the way olympiads give partial marks. Once one test in a group fails, the rest of that group are
  skipped, so wrong solutions take less of the judge's time. Students see each group's points and
  where it failed. IOI contests and assignments' partial marks follow the groups.

### Time and memory limits per organization

- **Set your own time and memory limits per language** under Manage › Settings › Time and memory,
  for your assignments, contests and members-only problems: more time for Java, less for a speed
  round. Leave a box empty for the platform's default. The platform sets
  how high you may go (10 seconds and 1,024 MB to start), and a problem with its own limits keeps
  them.

### Feedback rounds

- **Ask students about their teachers.** Under Manage › Feedback rounds, open a round such as
  "Semester 1 faculty feedback" for some classes: each student rates every teacher of their
  subjects on a few questions, and the bell reminds them until they have. Teachers see their own
  results under My feedback; you see everyone's, by teacher and by subject. A round can be limited
  to some subjects. Nobody sees who answered, and nothing shows until at least three students have.
- **The platform sets the feedback form** every new round starts with (Dashboard › Feedback form);
  each round can still change its own questions.

### Your own study plans

- **Organizations make their own study plans** under Manage › Study plans: an ordered set of
  library problems and your own members-only problems. Your members find them under Study plans
  in the Coding lab, with what they've solved, and nobody outside sees them.

### Syllabus topics on assignments

- **Tag an assignment with the syllabus topics it covers.** The assignment form's new Syllabus
  topics picker lists each class's topics, the classes it's for first. On a class's Classwork, each
  syllabus topic now shows the assignments that cover it.

## 24 November 2026

### Confirm it's you before changes that matter

- **People with two-factor sign-in are asked for a fresh code** before changes that do lasting
  harm in the wrong hands, when their last code is more than 10 minutes old: roles and
  permissions, grade overrides, extensions and exam time, organization, LMS and platform
  settings, API keys and webhooks, plans and prices, and deleting content. The code can come from
  the authenticator app, an email, or a backup code; then the change goes ahead without starting
  over. Each one is in the activity log.

### Safer sign-in

- **Too many attempts from one network are slowed down:** wrong passwords, new accounts and
  emailed links each have a limit per network, so nobody can try passwords across many
  accounts or flood inboxes. Past it, the page says to wait a few minutes. Right passwords
  never count, and the limits leave room for a whole lab or cohort acting at once.

### Plans and payments

- **Organizations choose and pay for their plan** under School › Plan and billing: the features
  they use, for their students and staff, with the price shown as they choose. Pay monthly, per
  semester or yearly through Razorpay (UPI, cards, net banking), with GST invoices to download.
  Adding mid-period costs only the days left; a smaller plan starts at the next period.
- **Limits with time to act:** a notice at 90% of the students or staff a plan allows, 30 days
  past it, and a reminder a week and a day before a period ends. A plan that lapses pauses adding
  people; nothing else stops.
- **Nothing changes until billing is switched on.** Organizations from before keep everything.
- **For the platform:** Dashboard › Plans lists every organization's plan, sets one by hand, edits
  the prices, and compares each organization's revenue with what its judging costs.
- The privacy policy names Razorpay and says how long invoices are kept; the terms describe plans
  and payments.

## 23 November 2026

### Files on Cloudflare

- **Images in problems and lessons are served from Cloudflare** (their own address, cached near
  you), and the files you download (exports, import reports) are kept there privately, each
  download a link that works for a few minutes. Links to images already in statements keep
  working. The privacy policy names Cloudflare.

### Imports of up to 50,000 people, and faster lists

- **Import members and students from files of up to 50,000 rows** (from 5,000 and 3,000). A
  big file is sent in parts, checked in the background with a summary and the problem rows, and
  added when you say so; the full report downloads as a file. Small files work as before.
- **Linking parents, putting riders on buses and giving residents beds from a list are about
  30 times faster**: 3,000 rows in under a second, where they took 20 to 25 seconds.

### Big exports and years of any size

- **Download CSV on gradebooks and Reports works at any size.** The file is made in the
  background, with a progress bar, and downloads by itself when it's ready; a gradebook of 20,000
  students takes about 15 seconds. You can leave the page: the file waits for you for a day.
- **Making an academic year current, and promoting students, work for any number of students**
  (they failed past about 32,000).

### Alerts when something goes wrong

- **Monitoring now emails you** when something goes wrong: no judge online, code waiting for a
  judge, system errors, email failing or stuck, a webhook backlog, a judge machine that failed to
  set up, or the month's judge cost going past a limit you set. Critical problems are emailed at
  once and warnings once they've lasted 5 minutes, each only once, with an "all clear" when it's
  fixed. Owners get them; give other staff **Get monitoring alerts** in their role. Switch them
  and set the cost limit in Dashboard › Settings › Alerts; Monitoring lists recent alerts.

### Judges sign in with a login that can only judge

- Judges run students' code, so they now sign in to the database with their own login that can
  only judge: it reads the queue and the tests and records results. It can't see people, grades
  or anything else, and can't delete graded work. Dashboard › Judges shows which login each judge
  uses. Operators switch over once, as the README describes.
- Monitoring's chart tables open in a side panel with each line's highest value and average.

## 22 November 2026

### Automatic scaling, monitoring and costs

- **Judges can scale themselves** (Dashboard › Judges › Judge settings, off until switched on):
  another judge starts when code has waited 30 seconds or an exam is about to open, and the
  ones it started end once they've been idle for 20 minutes. It never goes past the limit you
  set, and never ends a judge a person started.
- **Dashboard › Monitoring** shows whether everything is healthy and what's wrong right now, the
  four golden signals, and charts over the last hour, 6 hours, day or week: how much code is
  judged, how long it waits (with the slow and outage lines), errors, how full the judges are,
  and email and webhooks sent and failed, with the reasons. Every chart opens as a table.
- **Dashboard › Costs** shows what judge machines cost this month, by organization, with a
  forecast for the month.

### Judge machines from the dashboard

- **Update judges from the dashboard.** Each judge shows which version of the code it runs, and
  ones behind the site are marked. **Update** replaces a judge with a fresh one running the
  latest code, one at a time, so nothing slows down; if the new one fails, the old one keeps
  working. A **Setup check** tries everything a start needs and says in plain words what's wrong,
  and a judge that fails to set up shows the end of its log.
- **Start and stop judges from Dashboard › Judges** (platform staff with "Manage judges"): a
  machine for everyone or for one organization, with its progress as it starts. Stop lets it
  finish its work first. A limit on how many run at once keeps costs in hand.

### An organization's own judges

- **A college can have judges of its own.** Its students' code then runs only on its own
  machines, so its exams aren't slowed by anyone else's load; when those machines are idle they
  help everyone else. If they stop, its work moves to the shared judges until they're back.
  How to set one up: Scaling and operations › An organization's own judges.

### Faster from India

- **Pages and saves are quicker** for people in India: the website and its database now run in
  Mumbai instead of Sydney, so each request no longer crosses to Australia and back.
- **The privacy policy** says where data is kept now: the website and the database in India,
  submitted code run in Australia.
- **Large organizations.** A notice to a whole year of thousands of students now reaches every
  one of them, and their parents, in the bell and by email. Before, past about 13,000 people it
  quietly reached nobody.
- **Imports are much faster.** 5,000 members, or 3,000 student records, are added in about a
  second instead of half a minute. A file with two people whose emails start the same way
  (john@ at two schools) no longer fails as a whole.
- **Gradebooks show 100 students at a time,** with search, so an assignment for a whole year of
  thousands opens quickly; the figures above still count everyone, and the CSV has everyone.
  Moving between pages is instant, and a new mark or submission shows straight away.
- **Fewer waits on each page.** The first page you open, a problem, a class, and the first
  management page of an organization now ask the server for everything at once instead of one
  thing after another, so they appear sooner.

## 20 November 2026

### Faster problem pages

- **The editor no longer jumps** while the playground or a problem page loads: the toolbar,
  notices and file tabs appear once, at their final size.
- **The problem shows first.** Your code appears at once as plain text, and the full editor
  starts a moment later (or as soon as you click into the code).
- **Topic pages** (`/problems/topics`) open faster: they no longer wait on the database before
  the saved copy is sent.

## 19 November 2026

### Where code runs, and Submit without the server

- **Python and JavaScript run in the browser** whenever the server can't run code, and for
  visitors. Only those two languages are offered then.
- **Grade in the browser** (Dashboard › Settings › Execution, off by default): lets Submit work
  while server execution is off. The browser runs every test's input and the server checks the
  outputs, so expected outputs never leave the server. Hidden tests' inputs do reach the
  student's browser. Such results are marked **Provisional**, and the server judges the same code
  again once it's back; that verdict replaces the provisional one. It's used for library
  practice, and by organizations that turn it on.
- **An organization's own switches** (Manage › Settings › Code execution): turn server execution
  off for your own work if the judge is failing, and allow grading in the browser. You can only
  narrow what the platform allows.
- **Each assignment and contest** chooses where its code runs: on the server, or in the students'
  browsers (Python and JavaScript only, with a warning in the form). It can also set a lower
  **submission limit per minute** than the platform's, never a higher one.
- How the three levels fit together: [Where code runs](/features/coding/where-code-runs/).

### Profiles

- **Account** (account menu) has two tabs: **Profile** (your name, profile address, headline,
  about you, city, links and phone) and **Security**. A checklist shows what's still missing.
- **A profile in each organization**: open anyone from Members, or your own from the sidebar's
  footer. It shows their roles and classes and the people linked to them: a student's record and
  parents, a parent's children, a teacher's subjects and classes. Staff profiles have a
  designation, department, staff number and start date, which staff can fill in themselves
  (their staff number is set by the office). Each part shows only to people allowed to see it.
  See [Profiles](/features/people/profiles/).

### For the platform

- **Modules for one organization** (Dashboard › Organizations › Modules): set any module off,
  optional or on from the start for that organization alone, over what its kind allows. See
  [Platform staff and organizations](/features/platform/platform-staff/).

### Around the site

- Saves and failures show a short notice in the corner, and a thin bar along the top shows a page
  or a save is on its way.
- The dashboards' header and sidebar show the GretLab logo. The sidebar has a footer with your
  profile, Account, and the docs.
- The page you're on stays in view in a long sidebar, problem list or row of tabs.
- Organization pages load a little faster: the sidebar's data is fetched in one go.
- The privacy policy says what profiles keep and who sees them.
- Search results describe the problem library and the playground more accurately: Python and
  JavaScript run in your browser, and other languages once you sign in.

## 17 November 2026

### Readings, quizzes, labs and projects in courses

- A course module can now have a **quiz**, a **lab** and a **project**, each optional. Tick them
  while writing the module, then choose questions or problems, points, a time limit and a weight.
- Students take a quiz or lab in **one attempt**, timed if you set a limit. A lab counts graded
  submissions made during the attempt. A project is handed in as a GitHub repository and marked
  by a teacher, with feedback.
- **Grades** on a class's course shows each student's scores and their **course grade**. Click a
  score to mark a project or let a student try a quiz or lab again.
- **Readings:** write lesson pages in a module (**Write a reading**, in markdown). Students read
  them on their own page with the module beside it, Previous and Next, and **Mark as completed**,
  which counts toward finishing the module.
- **Make a copy** now copies your own courses too, for example to run a new round of renewed
  training with fresh quizzes, labs and projects.

### The landing page and the logo

- The landing page at the site's address now opens for signed-in people too, with **Your home**
  in its header. Signing in still takes you to your home.
- The logo takes you to your home when you're signed in, and to the landing page when you're not.
- Email previews and test emails (**Dashboard › Emails**) now link to your site's own address
  instead of a made-up one.

## 15 November 2026

### A landing page

- Visitors to the site now land on a page for colleges and cohort programs: the coding lab that
  grades itself, shown inside a week you can switch between a college's semester and a cohort's
  run. Each period shows what GretLab does in it, from lab exams and grade cards to mentors,
  GitHub projects and graduation.
- Its main button follows your settings: **Register your college** when sign-up is open, otherwise
  **Talk to us**, a short contact form on the page.
- **Enquiries** from that form are listed on **Dashboard › Landing page** to follow up and mark
  handled, and emailed to the contact email for organizations (Dashboard › Settings › Landing page).
- **Questions, answered:** an FAQ on the page.
- **Partners and testimonials:** add real institutions and quotes on Dashboard › Landing page; each
  section appears only once it has some.
- Signed-in people still go straight to their home.

### Fixes

- The **d** shortcut for light and dark no longer fires while you type in the code editor or a
  field, or choose from a menu or list. It still works anywhere else on the page.

### Readable problem addresses and topic pages

- Problems have addresses made from their titles: `/problems/integer-operations` instead of
  `/problems/p2`. Old addresses keep working: they send people, links and search engines to the new
  ones, and the API still accepts them. Progress saved in a visitor's browser moves with them.
- If a problem's address is changed, the old one keeps leading to it, and no other problem can take it.
- **Topic pages:** every tag has a page listing its problems easiest first, at
  `/problems/topics/<tag>`, and `/problems/topics` lists them all. **Browse by topic** in the library,
  and a problem's tags, lead there.

### Privacy policy and terms of use

- New [privacy policy](https://gretlab.grettech.com/privacy) and
  [terms of use](https://gretlab.grettech.com/terms), in plain language.
- Who runs the site, its contact email, grievance officer, postal address and governing law are set in
  **Dashboard › Settings › Legal**.
- Sign-in and sign-up say that continuing accepts both; every sign-in page links them.

### Search engines, a new logo and the name GretLab

- The site's address, description, tagline, indexing and Google and Bing verification codes are set in
  **Dashboard › Settings › Search engines** (see
  [Site settings, search and legal](/features/platform/site-settings/)).
- Public pages have their own titles, descriptions and canonical addresses; there's a sitemap,
  `robots.txt`, and structured data for search results.
- Links shared on WhatsApp, Slack, LinkedIn or X show a card: one for the site, one for each problem.
- A new logo: code braces holding a check, for code that's been judged and graded. It's the site's icon,
  the phone home-screen icon and the logo on share cards.
- The name is written GretLab everywhere.

### Documentation

- This documentation site: every feature role by role, setup and operations, and reference tables
  read from the app itself.

## 14 November 2026

- **The organization switcher** now also narrows the leaderboard and your home to the organizations
  you choose. The leaderboard never names anyone's organization.
- **Names sort the way people read them:** Grade 6 before Grade 10.
- **Layouts:** wide tables scroll in their own box instead of hiding columns on phones; editors and
  details open in side panels.
- **Long lists** (members, parent links, organizations, report tables) load a page at a time, with
  search.
- **Days off:** no registers, lessons or check-in are expected on days that aren't school days.
- **Holidays** for each organization, and a **calendar of everything dated** (exam papers, leave,
  training, cohort runs, holidays).
- **The coding lab is a module** an organization can switch off.
- **Sidebar groups fold**, and remember it.
- **Integrations:** organization API keys and signed webhooks. See [the organization API](/api/).
- **Leaderboard:** your rank in the summary and your row marked.
- **Links only lead where you can go;** a page you can't open says so instead of loading forever.
- **Platform staff** can act inside, or only look inside, any organization, recorded in its activity
  log.
- **Errors** show a short reference you can quote to support.

## 13 November 2026

- **Kinds of organization** (school, college, coaching institute, cohort program, company, community,
  other), each with its own words, group levels, role names and modules, chosen once at creation.
- **Suggested roles** for each kind, offered on the Roles page.
- **Colleges:** semesters, course credits, SGPA and CGPA on a grade card; course-wise attendance with
  the minimum to sit exams.
- **Cohort programs:** run dates, a mentor per pod, learner progress and graduation certificates.
- **Companies:** assigned training with due dates and renewal, and expiring certificates.
- **Communities:** open groups members join themselves, and events with places and a waitlist.
- **Email and password sign-in** beside Google, with confirmation and password reset.
- **Email templates:** every email is branded, has a plain-text copy, and can be edited from
  **Dashboard › Emails**.
- **A home for members:** your schools, work due, contests and practice in one place.
- **Admin and staff dashboards** share one frame with the organization pages.

## 12 November 2026

- **School modules:** attendance registers, subjects, timetables (with teacher clashes caught), parent
  accounts, library loans, transport routes and hostel beds.
- **Student records:** academic years, admission numbers, enrolments, promotion to the next year and
  importing students.
- **Exams and report cards:** papers per subject and class, marks entry, results and ranks,
  publishing, remarks and a comment bank, printable report cards.
- **Leave** for students, parents and staff, decided by class teachers and the office; approved leave
  excuses absences.
- **Staff attendance** with self check-in.
- **Admissions:** families apply online; the office reviews and admits into student records.
- **School sign-up**, with set-up and optional approval.
- **PDFs:** report cards, transfer certificates and ID cards.
- **Two-factor sign-in:** an authenticator app, codes by email and backup codes.
- **A richer activity log:** who, what changed and where from, with filters and CSV.
- **Role-based homes** for admins, teachers, students and parents.

## 11 November 2026

- **Notification settings** at three levels (platform, organization, person), copies to co-teachers,
  and a weekly summary for owners.
- **Fine-grained permissions:** roles can grant single actions, such as grading without publishing.

## 10 November 2026

- **Platform staff roles** and one shared content library, with sharing to chosen colleges.
- **Courses** of library problems and questions, given to classes with release rules.
- **Templates:** assignments and exams written once and used for many classes.
- **Early warnings** for students who need attention, and **class discussions**.
- **Peer code review**, **GitHub projects** in assignments, a **calendar with an iCal feed**, and
  **certificates** with a public verification page.
- **LTI 1.3:** connect Moodle, Canvas or another LMS; grades go back to it.
- **Email** through an outbox with retries.
- Network-limited **lab exams** work on any host.

## 9 November 2026

- **Lab exams lock the site** during a sitting; problems written just for an assessment stay out of
  the library; problems can be imported from a file.
- Saving over someone else's newer edit is refused, with the choice to load theirs or keep yours.
- **Extensions and resubmission** for one student.
- **Notifications** with reminders and optional email.
- **A question bank** for quizzes in assignments, exams, contests and the daily challenge.
- Submissions that fail because of the judge are judged again automatically.

## 2 to 7 November 2026

- The first release: a coding lab with a secure code judge, the problem library, contests,
  assignments and a gradebook; then organizations with groups and roles; then classes, Markdown
  problems, saved drafts, feedback, lab exams and course outcomes.
