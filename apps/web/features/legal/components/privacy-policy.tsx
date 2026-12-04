import Link from "next/link"

import type { LegalFacts } from "../server"
import { Contact, Item, LINK, LegalPage, List, type LegalSection } from "./legal-page"

/*
 * The privacy policy. Every statement here must be true of the code: when a feature changes
 * what it keeps or who sees it, change this text and LEGAL_UPDATED (../server.ts) with it.
 * Written plainly, for students and parents as much as for schools.
 */

export function PrivacyPolicy({ facts }: { facts: LegalFacts }) {
  const { site, operator } = facts
  const we = operator === site ? site : `${operator}, which runs ${site}`

  const sections: LegalSection[] = [
    {
      id: "who",
      title: "Who is responsible for your data",
      body: (
        <>
          <p>
            {operator === site ? (
              <>This policy is {site}&apos;s (&quot;we&quot;, &quot;us&quot;).</>
            ) : (
              <>
                {site} is run by {operator} (&quot;we&quot;, &quot;us&quot;).
              </>
            )}{" "}
            There are two situations, and they matter for who you ask about your data:
          </p>
          <List>
            <Item term="Your own account and practice">
              When you sign up yourself, practise problems, enter public contests or use the
              playground, we decide how that data is used, and this policy is our promise
              about it.
            </Item>
            <Item term="Your school, college, company or community">
              When an organization uses {site} (for classes, attendance, assignments, exams,
              report cards, admissions and so on), the organization decides what it records
              about its members and why. We store and process that data on its behalf and
              under its instructions. Questions about those records, such as a mark, an
              attendance entry or a student record, go to the organization first; we will
              help it answer.
            </Item>
          </List>
        </>
      ),
    },
    {
      id: "collect",
      title: "What we collect",
      body: (
        <>
          <p>What we hold depends on how you use {site}.</p>
          <List>
            <Item term="Your account">
              your name, email address and handle. If you sign in with Google, Google tells
              us your name and email. If you use a password, we keep only a one-way hash of
              it (scrypt), never the password itself. Your profile holds what you choose to
              add: a headline, a few words about you, your city, links (a website, GitHub,
              LinkedIn) and a phone number, which is stored encrypted.
            </Item>
            <Item term="Two-factor sign-in">
              if you turn it on, the secret for your authenticator app (encrypted), and
              backup and emailed codes stored only as hashes.
            </Item>
            <Item term="Your code and work">
              code you run or submit, with its results; your working copy, saved every few
              seconds while you type, with a history of changes (the latest 2,000 per problem
              and language); answers to quiz questions; notes and lists; discussion posts,
              peer reviews and links to GitHub repositories you hand in.
            </Item>
            <Item term="Organization records">
              if your organization uses these parts of {site}: your classes and groups,
              attendance, timetable, marks and report cards, leave requests, library loans,
              bus route, hostel bed, admission applications and student records. A student
              record&apos;s date of birth, phone number and address, and the same details in
              admission applications, are stored encrypted. A student record may also give your
              category (General, EWS, OBC, SC or ST) and home state, kept so the organization
              can count its NIRF and NAAC totals: only its staff who may see student records see
              them, never other students, and its activity log records that they changed, not
              what to. For staff, the details an organization keeps about you (designation,
              department, staff number, the date you joined, a work phone stored encrypted, and
              your highest qualification, experience before joining and terms, which its NIRF and
              NAAC figures count).
            </Item>
            <Item term="Billing">
              if your organization pays for a plan: the billing details it gives (legal name,
              GSTIN, address and billing email), its plan, what each payment was for, who
              made it and when, and its invoices. Card, UPI and bank details go straight to
              our payment provider; we never see or keep them, only the provider&apos;s
              reference for each payment.
            </Item>
            <Item term="Fees">
              if your institution collects its fees in {site}: your fee plans, concessions given
              to you (with their reason), the payments made towards your fees (the amount, how it
              was paid, a cheque or transaction reference, when, and who at the institution
              collected it) and their receipts, kept as issued. Fees paid online go to your
              institution&apos;s own Razorpay account: card, UPI and bank details go straight to
              Razorpay, and we keep only its reference. The institution&apos;s staff who manage
              fees for your classes see them, and so do your linked parents, who can also pay.
            </Item>
            <Item term="Text messages">
              if you add a mobile number for SMS or WhatsApp: the number (kept encrypted), when you
              confirmed it and when you switched each on (your consent), and the messages sent to
              it (what they said, whose account sent them, and whether they were delivered). You
              can switch either off, or remove the number, under Notification settings, or reply
              STOP. Phone numbers in student records are never used for messages.
            </Item>
            <Item term="University registration and results">
              if your college is affiliated to a university in {site}: your registration with the
              university (the program, your admission year, the number it gives you and who
              approved it), your internal marks (entered by your college) and university marks
              (entered by the university), and the results worked out from them.
            </Item>
            <Item term="Placements">
              if your college runs its placement cell in {site}: your placement profile (a résumé
              link, skills, a note for recruiters, and whether you opted out), your passing-out
              year and any CGPA the placement office set by hand, the drives you applied to, your
              result in each round (with a coding round&apos;s score) and any offer (the package,
              the day, and whether you accepted), and whether you&apos;re going on to higher
              studies. Your CGPA and backlogs are read from your
              published results, not kept again.
            </Item>
            <Item term="Research records">
              if you teach at a college that keeps research records in {site}: the
              publications, patents, funded projects (with the money received), consultancy and
              PhD scholars you or your colleagues add with you on them, their evidence links, and
              whether the research cell verified them. Your colleagues on a record see it; the
              research cell sees them all.
            </Item>
            <Item term="Alumni">
              if you graduated from an organization that runs an alumni network in {site}: the
              year you passed out and your branch, and the profile you choose to fill in (company,
              role, city, higher studies, LinkedIn, a note, a phone number, stored sealed). The
              alumni office sees all of it. Other alumni and current students see your name,
              batch, branch, work, city, note and LinkedIn only if you list yourself in the
              directory, and your email and phone only if you also say you can be contacted. If
              you&apos;re a student and press &quot;I&apos;m interested&quot; on an alumni job
              post, its poster gets your name, email and résumé link.
            </Item>
            <Item term="Pay">
              if you&apos;re on the staff of an organization that runs payroll in {site}: your
              salary structure and amounts, your income tax regime and declared deductions, any
              pay and tax from earlier in the financial year you declare, your gender (for
              professional tax), your PAN, bank account and IFSC, UAN and ESI number,
              and each month&apos;s payslip (days paid, earnings, deductions, the employer&apos;s
              contributions, net pay). PAN, account, UAN and ESI numbers are stored sealed. You see
              your own payslips; people your organization lets run or see payroll see everyone&apos;s,
              and the bank and statutory files with full numbers, each download logged. Your
              organization keeps them for its own records and filings.
            </Item>
            <Item term="Referrals">
              your referral code and link; which organizations were registered or paid with it,
              and where each is (waiting, active, paying); what you earned from each payment and
              when we paid it out, with our payout note. Organizations referred see nothing about
              who referred them.
            </Item>
            <Item term="Feedback on teachers">
              if your organization runs feedback rounds: your ratings and comments about the
              teachers of your subjects. They&apos;re kept with your account only so you answer once
              and are reminded until you have; teachers and the people running the round see
              averages and comments, never who gave them, and nothing until at least three students
              have answered.
            </Item>
            <Item term="Passkeys">
              if you add one: a public key that can check it, its name, when it was added and last
              used, and a counter that shows if it was copied. The passkey itself stays on your device
              or password manager; GretLab never receives it or your fingerprint or face.
            </Item>
            <Item term="College sign-in">
              if your college signs you in to GretLab: the identifier its sign-in service gives you,
              linked to your account so you&apos;re recognised next time, and your name and email
              address from it. Your college&apos;s password never reaches GretLab.
            </Item>
            <Item term="Solution posts">
              if you share a solution to a library problem: your write-up, the code from the accepted
              submission you chose, your votes, comments and reports. People who&apos;ve solved the
              problem see the post with your name; moderators see how often a post was reported,
              never who reported it. You can delete your post or comments at any time.
            </Item>
            <Item term="Parents and guardians">
              the link between a parent&apos;s account and their child&apos;s, made by the
              organization.
            </Item>
            <Item term="Lab exams">
              during a timed exam, the network address you start and submit from (when your
              teacher limits the exam to a lab&apos;s network), and records of leaving the tab
              or full screen and of pasting text that wasn&apos;t copied on the page.
            </Item>
            <Item term="Activity and security">
              the network address and browser of actions recorded in an organization&apos;s
              or the platform&apos;s activity log, and failed sign-in attempts. To stop anyone
              hammering the site, we count how often each network address signs in, signs up,
              asks for emailed links or opens {site} from a learning management system.
            </Item>
            <Item term="The contact form">
              if you write to us from the front page: your name and email, your organization, its
              kind and roughly how many learners it has, your message, and the network address it
              came from, which is used only to limit how often one address can send.
            </Item>
            <Item term="Without an account">
              nothing on our servers about your code: it stays in your browser, and Python
              and JavaScript run on your own device.
            </Item>
          </List>
        </>
      ),
    },
    {
      id: "use",
      title: "How we use it",
      body: (
        <>
          <List>
            <li>To run {site}: signing you in, running and grading code, and showing your work, marks and progress to you and to the people allowed to see them.</li>
            <li>To send the emails you&apos;d expect: confirming your address, sign-in codes, password links, security notices, and notifications you can switch off in your notification settings.</li>
            <li>To keep accounts and assessments honest and safe: two-factor sign-in, pausing sign-in after repeated wrong passwords, checking code similarity when a teacher asks, and the exam records above, which are signals for a teacher, not proof.</li>
            <li>To bill organizations that pay for a plan: taking payments, issuing invoices with GST, and reminding those who manage billing before a period ends.</li>
            <li>For organizations that pay their staff through {site}: working out each month&apos;s pay and deductions, payslips, and the bank and statutory files their office downloads.</li>
            <li>For institutions that collect fees in {site}: keeping each student&apos;s fees and receipts, taking online payments into the institution&apos;s own account, and reminding students and their parents of fees due.</li>
            <li>To fix problems and keep the service running, using error reports and logs.</li>
            <li>To show ads on public practice pages (see <a href="#cookies" className={LINK}>Cookies and ads</a>).</li>
          </List>
          <p>
            We don&apos;t sell your personal data, and we don&apos;t give advertisers your
            name, email or work.
          </p>
        </>
      ),
    },
    {
      id: "see",
      title: "Who can see what",
      body: (
        <List>
          <Item term="You">everything about your own account and work.</Item>
          <Item term="Your organization's staff">
            teachers and administrators see what their role allows for the classes they
            run: your submissions and their results, your working copy and how it was
            written (for assignments they can grade, and for contests they run, only what you
            wrote while it ran), grades, attendance and records. Every
            change they make to members, roles and settings is recorded. Your profile in an
            organization (your classes, roles, record, parents and contact details) is
            shown to you, your linked parents and its staff who may see members; your
            account&apos;s phone number too.
          </Item>
          <Item term="Your practice">
            your own practice outside the organization&apos;s work is shared with it only if
            you choose to share your progress.
          </Item>
          <Item term="Classmates">
            your discussion posts (shown as &quot;Anonymous&quot; if you post anonymously,
            though teachers still see your name) and, where a teacher sets peer review, your
            code to your reviewers.
          </Item>
          <Item term="Other signed-in people">
            your name and handle on profiles and leaderboards, never your email.
          </Item>
          <Item term="Anyone with a certificate's code">
            its verification page: your name (not your email), the certificate&apos;s title,
            the organization, who issued it and when.
          </Item>
          <Item term="Parents and guardians">
            what their linked child can see about themselves, read only.
          </Item>
          <Item term="Your college's university">
            if your college is affiliated to a university in {site}, the university&apos;s staff
            whose role allows it see your academics: your name, your college&apos;s admission
            number, your registration, internal and university marks and results, your attendance
            figures, how many graded submissions you made in the coding lab, and your placement:
            your passing-out year and whether you&apos;re placed, with the company and package of
            your best offer. It also sees your college&apos;s totals (students, faculty, results),
            never a staff member&apos;s details. Never your email,
            fees, parents, hostel, transport, leave or the rest of your record, and nothing once
            your college stops being affiliated (published results stay on your report card).
          </Item>
          <Item term="Recruiters, through your placement office">
            when you apply to a placement drive, your college&apos;s placement office may send the
            company a spreadsheet of its applicants: your name, email, admission and university
            registration numbers, class, passing-out year, CGPA, backlogs, résumé link, skills,
            your note, your coding record (problems solved and contest rating), your result in
            each round and any offer. Your phone number only if the office chooses to include it.
            Recruiters don&apos;t sign in to {site}; each download is recorded in your college&apos;s
            activity log, and what the company does with it is under its own policy.
          </Item>
          <Item term="Enquiries">
            what you send through the contact form is read by the people who run {site} and look
            after new organizations, and emailed to them. It isn't shared with anyone else.
          </Item>
          <Item term="Our staff">
            people who run {site} may see data to support an organization or keep the
            service safe; when they act inside an organization it is recorded in that
            organization&apos;s activity log.
          </Item>
          <Item term="Systems your organization connects">
            if your organization links a learning management system (such as Moodle or
            Canvas) or its own systems through API keys and webhooks, the data it chooses
            goes to them, under its own responsibility.
          </Item>
        </List>
      ),
    },
    {
      id: "providers",
      title: "Service providers",
      body: (
        <>
          <p>{we} uses these companies to run the service. They handle data only to provide their service to us.</p>
          <List>
            <Item term="Vercel">hosting the website, in Mumbai, India.</Item>
            <Item term="Supabase">the database, in Mumbai, India.</Item>
            <Item term="Amazon Web Services">the servers that run submitted code, in Sydney, Australia, in an isolated sandbox with no network access.</Item>
            <Item term="Google">sign-in with Google, and AdSense ads on public practice pages.</Item>
            <Item term="Our email provider">sending the emails described above.</Item>
            <Item term="Razorpay">taking payments for organizations&apos; plans, and students&apos; fees into their institution&apos;s own Razorpay account (UPI, cards and net banking), in India.</Item>
            <Item term="GitHub">looking up the commit of a repository link you hand in for a project.</Item>
            <Item term="Twilio">sending SMS and WhatsApp messages to people who added their number and opted in, and telling us whether they were delivered or someone replied STOP; from our account, or from an institution&apos;s own Twilio account when it chooses one. WhatsApp messages also pass through WhatsApp (Meta).</Item>
            <Item term="OpenAlex and Crossref">looking up a publication&apos;s details and citation count by its DOI, when a teacher asks or once a week for research records. Only the DOI is sent: never a name, email or anything else of yours or your organization&apos;s.</Item>
            <Item term="Cloudflare">storing and serving files: images in problems and lessons (public, like the pages that show them), and the exports and import reports you download (private, reached only through a link that works for a few minutes). Stored in its Asia-Pacific region. Your images are listed for you by their file names, and only for you.</Item>
          </List>
          <p>
            Because of these providers, your data may be stored and processed outside your
            country: in India, where the website and the database run; in Australia, where
            submitted code is run; in the Asia-Pacific region, where files are stored; and
            wherever these providers operate.
          </p>
        </>
      ),
    },
    {
      id: "cookies",
      title: "Cookies and ads",
      body: (
        <>
          <List>
            <Item term="Signed in">a cookie that keeps you signed in, which scripts on the page can&apos;t read.</Item>
            <Item term="Referral link">if you follow someone&apos;s referral link, a cookie remembering its code for 30 days, so an organization you register from that browser counts as theirs.</Item>
            <Item term="Trusted browser">if you tick &quot;Don&apos;t ask again on this browser&quot;, a signed cookie that skips the second sign-in step for 30 days.</Item>
            <Item term="Preferences">small cookies and browser storage remembering your choices: Learn or Teach, which organizations&apos; content to show, light or dark theme, editor settings and folded menus.</Item>
            <Item term="Your code without an account">kept in your browser&apos;s storage, on that device only.</Item>
          </List>
          <p>
            Public practice pages show ads from Google AdSense. Google and its partners use
            cookies to show ads based on your visits to this and other websites. Read{" "}
            <a className={LINK} href="https://policies.google.com/technologies/partner-sites">
              how Google uses this data
            </a>{" "}
            and turn off personalized ads in{" "}
            <a className={LINK} href="https://adssettings.google.com">
              Ads Settings
            </a>
            . Assignments, exams, classes and organization pages have no ads.
          </p>
        </>
      ),
    },
    {
      id: "keep",
      title: "How long we keep it",
      body: (
        <>
          <p>
            We keep your account and work while your account exists, and organization
            records for as long as the organization keeps them, since marks, attendance and
            certificates are records it may need for years. Some things go sooner:
          </p>
          <List>
            <li>Invoices and payment records are kept for as long as India&apos;s tax and accounting laws require (up to eight years), even after an organization stops using {site}.</li>
            <li>Fee receipts and payments are the institution&apos;s accounting records: a receipt is never deleted, only cancelled with a reason, and they&apos;re kept as long as the institution keeps them.</li>
            <li>Those counts of how often a network address did something are deleted after a day.</li>
            <li>Emailed sign-in codes last 10 minutes, and password and confirmation links an hour or a day; each works once.</li>
            <li>Records of emails sent are deleted after 7 days, and of emails that failed after 30.</li>
            <li>Records of SMS and WhatsApp messages are deleted after 90 days; a code texted to confirm a number lasts 10 minutes and works once.</li>
            <li>An enquiry from the contact form is kept so we can follow it up; write to us to have yours deleted.</li>
            <li>Your working copy keeps its latest 2,000 changes per problem and language.</li>
            <li>Exam network addresses are kept until the teacher removes them, which they can do once they no longer need them.</li>
            <li>A file you export, and an import&apos;s report, are kept for a day so you can download them; the rows of a big import are kept, encrypted, only until it&apos;s added (or a day at most).</li>
          </List>
          <p>
            When you ask us to delete your account, we delete or anonymize your personal data
            within a reasonable time, except what the law requires us to keep and records an
            organization must keep, which we discuss with it.
          </p>
        </>
      ),
    },
    {
      id: "security",
      title: "How we protect it",
      body: (
        <>
          <p>
            Submitted code runs in throwaway sandboxes (gVisor) with no network and no access
            to the database or other people&apos;s data. Passwords are hashed; sensitive personal
            details and two-factor secrets are encrypted; connections use HTTPS; and who may
            see what is checked on every request, so taking someone&apos;s role away works at
            once. You can add two-factor sign-in and sign out of every device from your
            account&apos;s Security page.
          </p>
          <p>
            No system is perfectly secure. If a breach affects your personal data, we will
            tell you and the authorities as the law requires.
          </p>
        </>
      ),
    },
    {
      id: "rights",
      title: "Your rights and choices",
      body: (
        <>
          <p>Wherever you live, you can ask us to:</p>
          <List>
            <li>tell you what personal data we hold about you and give you a copy;</li>
            <li>correct data that is wrong or out of date;</li>
            <li>delete your account and data;</li>
            <li>withdraw consent you gave, without affecting what was done before;</li>
            <li>name someone to act for you if you die or become unable to (in India, under the Digital Personal Data Protection Act, 2023).</li>
          </List>
          <p>
            Write to us (see <a href="#contact" className={LINK}>Contact</a>) from the email
            address on your account; this is also how to delete your account, as there is no
            button for it on the site. We may ask you to confirm it&apos;s you. For records an organization keeps, such as marks or
            attendance, ask the organization; we will help it answer. You can also change
            many things yourself: your notification settings and emails, whether your
            organization sees your practice, your calendar link, and your sign-in methods.
          </p>
          <p>
            If you&apos;re not satisfied with our answer, you can complain to your data
            protection authority; in India, the Data Protection Board of India.
          </p>
        </>
      ),
    },
    {
      id: "children",
      title: "Children",
      body: (
        <p>
          {site} is used by schools, so many of its students are under 18. Students under
          18 should use it through their school or with a parent or guardian&apos;s
          permission. An organization that adds students confirms it has the consent the
          law requires from them or their parents. If you believe a child has signed up
          without it, write to us and we will delete the account.
        </p>
      ),
    },
    {
      id: "changes",
      title: "Changes to this policy",
      body: (
        <p>
          When we change this policy, we update the date at the top. If a change matters to
          how your data is used, we will tell you by email or on the site before it takes
          effect.
        </p>
      ),
    },
    {
      id: "contact",
      title: "Contact",
      body: (
        <>
          <p>For privacy questions, requests and complaints:</p>
          <Contact facts={facts} />
        </>
      ),
    },
  ]

  return (
    <LegalPage
      facts={facts}
      current="/privacy"
      title="Privacy policy"
      intro={
        <p className="text-body-md">
          What {site} keeps about you, why, who can see it, and what you can do about it.
          It applies to {site} at{" "}
          <Link href="/" className={LINK}>
            {facts.url.replace(/^https?:\/\//, "")}
          </Link>{" "}
          and its sign-in, email and API.
        </p>
      }
      summary={[
        <>Without an account, your code stays in your browser.</>,
        <>With one, your code and work are kept so you and the teachers of your classes can see them.</>,
        <>Your school or organization decides what it records about you; ask it first about those records.</>,
        <>We don&apos;t sell your data. Ads appear only on public practice pages.</>,
        <>You can ask to see, correct or delete your data at any time.</>,
      ]}
      sections={sections}
    />
  )
}
