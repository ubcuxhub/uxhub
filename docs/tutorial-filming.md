# Tutorial filming

Every tutorial video is filmed against local Supabase, never production. The
`tutorials` seed dataset puts the local database in the state just before each
video. See [`scripts/seed/README.md`](../scripts/seed/README.md#tutorial-dataset)
for how it works.

```bash
pnpm supabase:local --tutorials=<video>   # reset, then the state before that video
pnpm supabase:local                       # back to the everyday dataset
```

Switching datasets always needs a reset: the seed refuses to write one dataset
over the other. Re-run the same command to retake a video. Sign-up and other
emails arrive in local Mailpit at <http://127.0.0.1:15434>. Membership checkout
(video 3) needs the Square sandbox keys in `.env.local`.

## Videos

Filmed in this order; the playlist puts the member videos first.

| Video | Stage command | What the database holds |
| --- | --- | --- |
| 1. Creating an event (admin) | `--tutorials=1` | Background events only; no tutorial event, no Jane Doe |
| 2. Getting started (member) | `--tutorials=2` | The tutorial event, published as video 1 leaves it; Jane still to sign up |
| 3. Becoming a member | `--tutorials=3` | Jane signed up and through setup, no membership |
| 4. Finding and applying to events | `--tutorials=4` | Jane has an Explorer membership, no application |
| 5. Reviewing applications (admin) | `--tutorials=5` | Jane's application and nine others submitted; John Doe accepted with a ticket; three reviewer notes |
| 6. Teams for events (member) | `--tutorials=6` | Jane accepted with a ticket; no teams yet |
| 7. Event day: agenda, teams, check-in (admin) | `--tutorials=7` | The event is happening now, with check-in open; Jane's team with John, two other teams, two attendees without a team |
| 8. Admin dashboard and search | `--tutorials=8` | Same as 7 |
| 9. Users and club settings | `--tutorials=9` | Same as 7 |

Seed video 7 on the day you film it: the event starts at the top of the hour
before the seed run and lasts six and a half hours (at the latest 17:00 to
23:30, so seed before 23:00).

Video 7's staff team management needs TUT-002, which is not built yet.

## Accounts

All sign in with password `123456`.

| Account | Email | Role |
| --- | --- | --- |
| Admin 1 | `tutorial-admin1@example.com` | admin |
| Admin 2 | `tutorial-admin2@example.com` | admin |
| Manager 1 | `tutorial-manager1@example.com` | manager (Club Settings) |
| Manager 2 | `tutorial-manager2@example.com` | manager (Club Settings) |
| Jane Doe | `jane.doe@example.com` | member; signs up on camera in video 2 |
| John Doe | `john.doe@example.com` | member; joins Jane's team by invite link in video 6 |
| Bob Smith | `bob.smith@example.com` | spare member |

About 25 more members (Alice Brown, Sam Lee, …) fill the user directory, the
review queue and the attendee lists. Nobody can sign in as them.

### Jane's details (videos 2 and 3)

Type these so later stages match what was filmed:

- Name: Jane Doe; email `jane.doe@example.com`; password `123456`
- Pronouns: she/her; phone: 604 555 0301
- UBC student, Faculty of Arts, Cognitive Systems, year 2, student number
  38251467
- Interests: UX research, Interaction design
- Membership (video 3): Explorer

### Jane's application (video 4)

- What year of study are you in? **2**
- Which area do you most want to work on? **User research**, **Prototyping**
- Why do you want to join the Design Challenge? *I have done user interviews in
  class but never taken an idea all the way to a prototype with a team. I want
  to practise that under a real deadline.*

### Jane's team (video 6)

Jane creates **Sticky Notes**, and John joins it through the invite link.

## The tutorial event (video 1)

Type these values in the event builder. Dates are relative to the day you seed
stage 2 (the filming day).

| Field | Value |
| --- | --- |
| Name | UX Hub Design Challenge |
| Page URL | `design-challenge` |
| Short overview | Team up and design a solution in one day. |
| Long overview | Spend a day working in a small team on a real campus design problem. You get the brief in the morning, research and sketch with mentors, build a clickable prototype in the afternoon, and present it to a panel of judges. Open to every experience level: apply on your own or with friends. |
| Cover image | `scripts/seed/data/images/5.png` |
| Banner | `scripts/seed/data/images/banner-3.png` |
| Date | Two weeks after filming day |
| Location | In person: AMS Nest, Room 2306, map link `https://maps.app.goo.gl/9x8k2Qm4Zt6bXQ5s7` |
| Price | Free |
| Capacity | 40 |
| Registration | Opens a week before filming day at 9:00 AM; closes three days before the event at 11:59 PM |
| Applications | On, with the questions below |
| Release decisions on | Off (applicants see a decision as soon as it is made) |
| Teams | On; minimum 2, maximum 4; no deadline |
| Marketing page | Hosted |

Agenda, one day titled **Challenge day**:

| Item | Time | Check-in |
| --- | --- | --- |
| Door check-in | 9:30 AM – 4:00 PM | On |
| Welcome and challenge brief | 10:00 – 10:30 AM | Off |
| Research sprint | 10:30 AM – 12:00 PM | Off |
| Lunch | 12:00 – 12:45 PM | Off |
| Prototype sprint | 12:45 – 2:45 PM | Off |
| Presentations and judging | 2:45 – 4:00 PM | Off |

Application questions, all required:

1. **What year of study are you in?** Multiple choice: 1, 2, 3, 4, 5+, Not a
   student.
2. **Which area do you most want to work on?** Checkboxes: User research,
   Visual design, Prototyping, Presenting.
3. **Why do you want to join the Design Challenge?** Long answer, up to 500
   characters.

Save it as a draft, then publish.

## Background data

Four past events with attendees and check-ins (Welcome Back Social, Intro to
Figma Workshop, Portfolio Critique Night, Industry Panel: Breaking into UX), two
upcoming published events (Design Systems Talk, Accessibility Workshop) and one
draft (Spring Showcase). Membership tiers are the default dataset's, which
mirror production.
