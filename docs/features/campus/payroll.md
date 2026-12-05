---
title: Staff payroll
description: Salary structures, each staff member's pay, a month worked out with PF, ESI, professional tax and TDS, approved by a second person, then payslips, the bank transfer file and the statutory summaries.
glance:
  who:
    - role: Accountant
      note: sets up pay, prepares and adjusts each month
    - role: Principal or owner
      note: approves the month, which locks it
    - role: Staff
      note: see and download their own payslips
  where:
    path: /orgs/<slug>/manage/payroll
    menu: "School › Payroll, and My payslips"
  permissions: [payroll.manage, payroll.prepare, payroll.approve, payroll.view]
  module: payroll
---

Payroll pays your staff each month: it works out what everyone earns, what is deducted for
provident fund, state insurance, professional tax and income tax, and gives you payslips, a
bank transfer file and the summaries your accountant files from. GretLab never moves money: you
upload the bank file to your bank yourself.

It's off until switched on in Settings › Modules. The suggested **Accountant** role can prepare
payroll; someone else approves it.

## The rates come from the platform, by financial year

Statutory rates change: the PF wage ceiling, ESI's ceiling, the income tax slabs and each
state's professional tax. GretLab keeps them as settings for each financial year (April to
March), never in code, under **Dashboard › Payroll rules** for platform staff. A year's rates
must be marked **checked** before any organization can run payroll on them, so nobody is paid on
figures nobody confirmed. If a month is refused with "rules aren't checked", ask GretLab's
support.

## Setting up

Under **School › Payroll**:

- **Settings:** your state (for professional tax), whether PF is worked out on wages capped at
  the ceiling or on full wages, the pay day, and the account salaries are paid from.
- **Salary structures:** named sets of components. Each is an earning or a deduction, a fixed
  amount or a percent of Basic, and says whether it counts for PF, ESI and tax and whether it's
  reduced for unpaid days. Every structure has Basic.
- **Staff pay:** for each staff member, a structure and its amounts from a date, their income tax
  regime (new, or old with the deductions they declared), gender (some states' professional tax
  depends on it), PAN, bank account and IFSC, UAN and ESI number. Only people who hold a staff
  role are listed; students never are.

If someone was paid earlier in the financial year before payroll here (the months before you
started using GretLab, or a previous employer's pay, as they declare it), enter that **taxable
pay and TDS** on their pay with its financial year. It counts toward that year's tax, so the TDS
each month is right; without it, tax for a mid-year start is deducted too little.

PAN, account, UAN and ESI numbers are stored sealed and shown as their last four digits.
Changing settings or someone's pay asks for your second sign-in step.

## A month

1. **Prepare** the month. GretLab works it out in the background for any number of staff:
   - **Unpaid days** from approved unpaid leave ([Leave](/features/daily/leave/)) and days marked
     absent or half-day in [Staff attendance](/features/daily/staff-attendance/); components
     marked so are reduced for them.
   - **PF** (employee and employer, the employer's split between pension and EPF), **ESI** for
     those under its ceiling, **professional tax** by your state's table, and **TDS**: the year's
     tax projected from the months already approved and the pay for the months left, less what's
     been deducted so far.
2. **Adjust** any line with a one-off earning or deduction (an arrear, a bonus, a recovery), each
   with a reason. Preparing again keeps the adjustments.
3. **Approve.** Someone with "Approve payroll" who didn't prepare or last adjust the month
   approves it, with their second sign-in step. The month locks.

Everything is in the activity log, without amounts or account numbers.

## After approval

- **Payslips.** Everyone paid is told their payslip is ready. Staff find theirs under **My
  payslips**, as a PDF. Whoever may see payroll can download anyone's.
- **Files** on the month's page, as CSV:
  - the **bank transfer file**: beneficiary, account, IFSC, net pay, narration and your account;
  - the **salary register**: PAN, UAN, days paid, each earning and deduction, net pay and the
    employer's PF and ESI;
  - **PF, ESI, professional tax and TDS summaries** with what each filing needs.

The month's page also gives the **PF ECR file**, EPFO's text upload: one line per member with a
UAN (anyone without one is left out, and the download's log entry says how many).

## Year end

**Payroll › Year end** shows each financial year's staff with their pay and TDS:

- **Form 16 Part B** for each person: salary from the approved months, what isn't taxable, pay
  declared from earlier in the year, the standard deduction, Chapter VI-A deductions (old regime),
  the tax by the year's rules, and the TDS deducted. Staff download their own from **My
  payslips**. Part A (the TDS certificate) comes from TRACES; issue the two together, signed.
- **24Q data** for each quarter: Annexure I, one row per salary payment under section 192 with the
  date it was paid (your pay day: up to the 10th is early the next month, later is in the month
  worked), and with the fourth quarter, Annexure II, each person's year. Load them into NSDL's
  return software with the challans you deposited.

Set the institution's **TAN** and **PAN** under Settings first; they're printed on Form 16.

These files hold full account and PAN numbers, so only people who may see payroll get them, and
each download is logged. Filing PF, ESI, professional tax and TDS returns stays your
institution's job: check the figures before you file.

## Gratuity

Under the Payment of Gratuity Act, which covers teachers too: 15/26 of the last month's basic and
DA (the components that count for PF) for each year of service, a part over six months counting
as a year, paid on leaving or retirement after five completed years, and on death or disablement
whatever the service, up to ₹20 lakh. The figures are part of each year's rules.

- **On leaving:** under Staff pay, **Gratuity** beside the person works it out from their joining
  date (their staff details' start date, else when their pay here began) and their last day, then
  adds it to a prepared month as a one-off, tax-free up to the limit.
- **The liability:** Year end shows what everyone has earned so far, as if they left today, and
  how much of it belongs to those past five years, for your accounts and audit.

## Statutory bonus

The Payment of Bonus Act leaves out not-for-profit educational institutions, so it's off unless
you switch it on under Settings (coaching institutes and companies it covers). Choose the year's
percent (8.33% to 20%); Year end works out each person's bonus from the year's approved months
(basic and DA capped at ₹7,000 a month, only months within ₹21,000, at least 30 days worked, at
least ₹100) and adds it to a prepared month as a taxable one-off.

GretLab files nothing: the ECR is uploaded on
EPFO's portal, and the 24Q return is made in NSDL's software from the data.
