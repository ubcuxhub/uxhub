# Event emails tab

Status: steps 1 and 2 are built (2026-12-29): the tab, its status and usage,
messages for every email except refunds, switches for five of them, and the
reminder's times. Step 3 is only worth building if execs need it
([Build order](#build-order)). How the database side works:
`supabase/README.md`, "Event emails tab".

Each event gets an **Emails** tab that lists every email the event can send,
shows what was sent, and lets UX Hub execs add a message to it or turn it off.

## Why

- **Nobody can see whether an email went out.** The app records most sends, but
  no screen shows them. "Did they get the email?" takes a database query.
- **The daily cap is invisible.** Decisions, offer reminders and event reminders
  share 70 emails a day (`supabase/README.md`, "Daily bulk email cap"). After a
  large release, some applicants hear a day later, and execs can't tell why.
- **The controls were scattered.** Decision messages were under Applications in
  the event builder and reminders under Registration. The other emails have no
  controls.

## Scope

**In:** one tab per event, with sending status, today's usage, custom messages
and a few on/off switches.

**Out:**

- Editing an email's full text ([Later](#later-club-wide-emails)).
- Sign-up and password reset emails. Supabase sends them, and a bad edit could
  lock people out.
- Membership receipts, which belong to no event.
- One-off announcements to attendees.

## The tab

`/admin/events/<id>/emails`, in the event manager beside Overview and
Applications. Every event has it. It is a table like Manage Users and Manage
Events, in the order people get the emails. Rows appear only when they apply:
an event without applications has no decision emails.

```plain text
70 of 70 application and reminder emails sent today, across all events. The rest go out after 5:00 PM.

Email                     When it sends                       Message    Status
Application received      When someone applies                Standard   107 sent
Accepted                  When decisions are released         Custom     40 sent
Waitlisted                When decisions are released         Standard   20 sent
Not accepted              When decisions are released         Standard   10 sent, 37 waiting
Confirm your spot         24 hours before the offer expires   Standard   None yet
Registration confirmed    When someone registers              Standard   45 sent, 1 failed
Event reminder            1 week, 1 day before the event      Custom     Scheduled for Jan 8
Refund issued             When a refund goes through          Standard   2 sent
```

The table holds no controls. Clicking a row opens that email in a side panel
over the list, at its own URL (`/admin/events/<id>/emails/accepted`), so a
refresh or a shared link keeps it open. An unknown email, or one the event
can't send, is a 404. "Refund issued" shows for an event with a price or a
refund.

The usage line gives the reset time, midnight UTC in Vancouver. With no cap it
shows the count alone.

### What each email allows

| Email | On/off | Custom message |
| --- | --- | --- |
| Application received | Switch | Yes |
| Accepted | Always on: offers expire | Yes |
| Waitlisted, not accepted | Switch | Yes |
| Confirm your spot | Switch | Yes |
| Registration confirmed | Always on: it's the receipt | Yes |
| Event reminder | Switch, and any of 1 week, 3 days, 1 day and 2 hours before | Yes, one for all |
| Refund issued | Always on: it's the record of the refund | No |

Every panel has the same switch; an always-on email's is muted, with the reason
beside it. Everything starts on, with a reminder one day before.

- **Off stops everything unsent**, retries included. An email already claimed by
  a job is checked once more right before it goes.
- **On again sends only what becomes due from then on**, never what was missed:
  someone rejected and released while "Not accepted" was off never gets that
  email. Off and on again before the release changes nothing.
- Someone who moves on still gets the next email. Waitlisted while that was off,
  then accepted, they get the accepted one.

### Reminder times

| Time | Stops being sent | Says |
| --- | --- | --- |
| 1 week before | 5 days before the start | "Coming up on Friday, January 15" |
| 3 days before | 36 hours before | "See you on Friday, January 15" |
| 1 day before | 12 hours before | "See you tomorrow", or "today" past midnight |
| 2 hours before | At the start | "Starting soon" |

The daily cap can hold a reminder until the next day, so the first two have
room for that and name the date instead of counting days.

- While reminders are on, at least one time is ticked. Off hides the times and
  remembers them.
- A time that had passed when it was ticked, or when reminders were turned on,
  isn't sent. The panel marks it "Already passed".
- Someone who registers after a time gets only the later ones. Nobody gets the
  same time twice, even if it is unticked and ticked again.
- When the cap is tight, the event that starts sooner goes first. The panel
  warns when an event has more attendees than the cap.

### Status

| Label | Meaning |
| --- | --- |
| Sent | Resend accepted the email. This doesn't prove it reached the inbox. |
| Waiting | Due or being sent, or held by the cap, a retry or the next run |
| Failed | Every attempt failed, or it became too late to send. The app won't try again. |
| Off | The email is switched off. Any counts follow: "Off, 107 sent". |
| Scheduled for … | Has a known send time that hasn't come |
| None yet | Nothing sent, due or scheduled ("None sent" once the event is over) |

When nothing can send, the top of the tab says why: the event is a draft (only
execs get its application emails), it is canceled or over, or student events are
off. A canceled or ended event still shows its counts and opens its emails, but
nothing can be edited.

### The panel

`src/features/admin/components/event-manager/EventEmailPanel.tsx` fills the
drawer that user and event records use (`RecordFrame`, with no expand button):
a preview with a message box in it, **Send test to me** and **Save**. The
preview's words come from the templates that send the email. The message goes
after the intro, or after the details in a registration or reminder email.
The switch is above the preview, and so are the reminder's times. "Refund
issued" is a preview only.

- One **Save** covers the switch, the times and the message, in one database
  call: all of it is saved or none. If it fails, or someone else changed the
  email first, everything typed stays.
- Closing the panel, opening another email or following a link asks first when
  there are unsaved changes. Browser Back can't be held back.
- Only the message is editable: bold, italic, links and lists, up to 1,000
  characters. The app writes everything else, so a deadline, amount or link
  can't be deleted or mistyped.
- A blank message sends the standard email, and so does one that can't be read.
- All of an event's reminders carry the same message.
- Saving is live at once and reaches every email not sent yet. It never resends
  one.
- A test sends what is on screen, saved or not. Tests use the same Resend quota,
  so there is a 30-second wait between them, which closing the panel or opening
  another email doesn't skip.

### Moving out of the builder

The **Decision emails** and **Reminder email** cards left the builder, so each
setting has one home. The builder doesn't link to the tab. The release date and
"Confirm by" stay in the builder: they decide when applicants see a decision,
not only when the email goes.

This changes one behaviour: the builder saved these settings with the rest of
the event, and the tab saves them on their own. An unpublished draft's values
moved with them.

## How it works

### Where status comes from

No new log. Each email already has a record:

| Email | Record |
| --- | --- |
| Decisions, confirm your spot | `application_emails.deliveries` |
| Application received | The same table |
| Event reminder | `event_reminders.sends` |
| Registration confirmed | `purchases.confirmation_email_*` |
| Refund issued | `purchase_refund_emails` |

- One function, `event_email_status(p_event_id)`, returns a row per email with
  its sent, waiting and failed counts. It gets "waiting" from the functions the
  jobs use to pick their work, so the tab and the jobs can't disagree. There is
  no last send time: the list has nowhere quiet to put it.
- The delivery tables are in private schemas, so the function is
  `security definer` and service role only. The page calls it after
  `requireAdmin()`. It returns counts, never addresses.
- Today's usage covers all events, because the cap does. It comes from
  `bulk_emails_used_today()`, which shares its count with `bulk_email.allowance`
  but not the lock the jobs claim under: a page view shouldn't hold it.
- Deleting an application or ticket deletes its send records, so a count can go
  down.
- A reminder the cap holds until it is too late leaves no record, so it doesn't
  count as failed.

### Where settings are stored

- **Step 1 changes no storage.** Decision messages stay in
  `event_application_settings.decision_messages` and the reminder choice stays
  in `events.reminder_schedule`. The tab writes them through its own actions.
- **Step 2 added `event_email_settings`**, one row per event: `messages` (jsonb
  keyed by email, same format as decision messages) and
  `application_received_enabled`. Decision messages stay where they are, which
  avoids moving live data for no visible gain.
- **The switches and reminder times** are in the same row
  (`*_event_email_switches.sql`): `switched_off`, `reminder_times` and
  `reminders_since`. An event that never saved its reminder there still uses
  `events.reminder_schedule`, so every older choice carried over as it was.
- An event with no row has every email on, and its reminder as chosen before.

### Risks

| Risk | Handling |
| --- | --- |
| A builder tab left open, or an old unpublished draft, overwrites settings saved in the new tab | The builder stops sending both fields, and the server ignores them from older clients and saved drafts |
| Two execs edit the same email | The save sends what it loaded. If that changed, nothing is saved, it asks the second exec to reload, and their changes stay on screen |
| An email is switched off while a batch is going out | Each email is checked again right before it is sent |
| Execs read "sent" as "delivered" | The label's help text says what it means. Delivery tracking would need Resend webhooks. |
| A message contradicts the locked text, such as another deadline | The preview shows both together |

## Build order

Each step is its own PR and is useful alone.

0. **Retries for "Application received" and refund emails** (done). It added
   the records the tab reads.
1. **The tab** (done): the list, status and today's usage, with the decision messages
   and reminder choice moved in from the builder.
2. **More control** (done): messages for the other emails, the switches and
   the reminder times.
3. **Per-person detail, only if execs need it:** who got each email, and a resend
   button for failed ones.

Tests to include: the counts match what the jobs claim, members can't call the
function or the save actions, an old draft can't overwrite a message, and a
blank message sends the standard email.

## Later: club-wide emails

A separate **Emails** page in the admin sidebar could hold:

- the standard wording every event starts from, editable once for all events
- usage, waiting and failed emails across all events
- emails tied to no event, such as membership receipts

An event's custom message would still slot into the standard wording, so the tab
wouldn't change. A sidebar page suits this better than Club Settings because
execs would also use it to check sending. Build it when execs ask to change the
standard wording, or need to follow several events at once.

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-28 | Custom messages, not full text editing | Some text differs per applicant, and mistakes can't be recalled |
| 2026-12-28 | No link from the builder to the tab | Not needed |
| 2026-12-29 | A table with a side panel instead of rows with a dialog | It matches Manage Users and Manage Events |
| 2026-12-29 | Five emails can be off; accepted, registration confirmed and refund issued can't | Offers expire, and the other two are records of a payment |
| 2026-12-29 | Switching an email on never sends the backlog | Nobody should get a late email about something they already know |
| 2026-12-29 | Reminders at 1 week, 3 days, 1 day and 2 hours, in any combination | Some events need more notice than a day |
| 2026-12-28 | Template editing goes in a club-wide page, later | It changes every event, not one |

## Open questions

1. Should every admin and manager be able to edit messages, or only admins? The
   proposal keeps today's rule: anyone who can edit the event.
2. Should "Failed" also alert someone, or is showing it in the tab enough? The
   proposal only shows it.
