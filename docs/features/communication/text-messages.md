---
title: SMS and WhatsApp
description: Some news by SMS and WhatsApp to students and parents who opt in, sent from GretLab's Twilio account or your own, with the wording you register.
glance:
  who:
    - role: Students and parents
      note: add their number and opt in
    - role: Owner and admin
      note: choose the account and which news goes by text
    - role: The platform's owner
      note: GretLab's account, its allowance and wording
  where:
    path: /orgs/<slug>/manage/settings
    menu: "Settings › Text messages; Notifications; Dashboard › Messaging"
  permissions: [org.settings.manage, org.notifications.manage, platform.messaging.manage]
---

Some news can also reach people by SMS or WhatsApp: a child's absence, fees due or received,
marks and results, a leave decision, a class notice, an admission update, a change to an event.

## Who gets a message

Only people who chose to. A student or parent adds their own mobile number under **Notification
settings › Text messages**, confirms it with a 6-digit code texted to it, and switches **SMS**
and/or **WhatsApp** on; that's recorded as their consent. Phone numbers in student records are
never used. Anyone can switch either off there, or by replying **STOP**. A parent's copy of their
child's news goes to the parent's own number.

## Which news goes by text

SMS and WhatsApp are **off until switched on**, event by event, on both the platform's and the
organization's **Notifications** page (they cost money). Someone who turned an event off for
themselves doesn't get it by text either.

## Whose account sends

Under **Settings › Text messages** an organization chooses:

- **Off.**
- **GretLab's account**, where the platform offers it and the plan includes Text messages. Each
  month it may send its students × the allowance (2 by default, counted in SMS parts and WhatsApp
  messages). Past that, messages are skipped (the bell and email still go) and whoever manages
  billing is told once.
- **Your own Twilio account:** its Account SID, auth token (kept sealed, never shown again), SMS
  sender (a number, a Messaging Service or your DLT sender ID) and optionally a WhatsApp number.
  You pay Twilio, there's no monthly limit here, and you register your own wording. Set the
  status callback and incoming message addresses shown on the card on your Twilio senders.

**Send me a test SMS** and **Send me a test WhatsApp** go to your own confirmed number.

## Wording

Each event has an SMS wording and a WhatsApp template:

- **SMS:** in India, SMS must match a template registered on the DLT platform. Write the wording
  as registered, with `{{org}}`, `{{title}}`, `{{body}}` and `{{link}}`. It's cut to two parts
  (306 characters, or 134 in Indian scripts).
- **WhatsApp:** a message a business starts needs a template approved in Twilio. Enter its
  Content SID (HX…); its variables are 1 the organization, 2 the title, 3 the details, 4 the link.
  Without one, that event isn't sent on WhatsApp.

## For the platform

**Dashboard › Messaging** (Manage text messages) shows whether GretLab's Twilio account is set
(`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM` in the
server's environment), switches it on, sets the allowance and its wording, and lists this
month's use by organization. **Monitoring** shows the last day's messages and warns when they
keep failing or wait too long.

## Related

- [Notifications and email](/features/communication/notifications/)
- [Plans and billing](/features/platform/plans-and-billing/)
