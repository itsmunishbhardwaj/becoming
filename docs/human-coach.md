# The human coach

Becoming ships with one coach: Carter, the app's own AI coach. A client can put a
real person in that seat instead. This is how that works, what it changes, and
what it deliberately does not do yet.

## What a coach is here

A coach is the person the app addresses on every screen: "Coach Shefali asks",
"From Coach Shefali", the coach bar on the week grid, the chat's coach strip. The
name was already a setting. A human coach now brings the rest of themselves:

| Field | Used for |
|---|---|
| `name` | Everywhere the app says "Coach …". The only required field. |
| `title` | The line under their name: "Leadership coach, EPICC certified". |
| `focus` | What they coach on, as chips on their card. Up to six. |
| `bookingUrl` | The "Book a session" button. |
| `email` | The "Email" button, with a subject already written. |
| `phone` | The "WhatsApp" button (`wa.me`). |
| `availability` | "Tue and Thu afternoons, IST" — a sentence, not a calendar. |
| `note` | One line in their voice, quoted on their card. |
| `program`, `color` | Their programme's name and their colour, shared with the coaching screens. |

Normalisation lives in `src/app/core/humanCoach.ts` and nowhere else: one
definition of a usable name, link, email and phone, shared by the setup form,
the invite link and the coach's own side.

## How a coach gets added

Two ways, both on `/coach-setup`, and both end with the same stored coach:

1. **Their invite link.** The coach fills in their own details on `/coach/studio`
   ("Make it yours") and copies the link. The client pastes it, sees exactly who
   is inviting them on `/coach-invite`, and accepts.
2. **Typed in.** The client types the details themselves, name first and the
   rest as far as they know it.

The invite link is the coach's details, base64url-encoded in the `c` query value.
Nothing is fetched to read it and nothing is written to a server, so the feature
works without a schema. It is a link, not a secret: it carries only what the coach
chose to publish on their card. A truncated link shows the "This link is
incomplete" page and a way to type the details instead.

## Where the coach lives

`localStorage`, key `becoming.coach.profile`, next to the older
`becoming.coach.name` (kept in step so an older build on the same device still
knows the name). The consequences are honest ones:

- The coach is per device and per browser profile. A second device needs the
  invite link again.
- There is no roster: the coach's dashboard and messages are still the design's
  sample data. Real clients, invitations accepted by email, and a coach seeing
  many clients need Supabase tables (a `coaches` row, a `coach_clients` join, and
  RLS so a coach sees only their own clients). That is his call, not something
  this change does.

## What changes for Carter

When a human coach is set, every chat turn carries the coach's card to
`/api/chat`, and `api/_lib/humanCoach.ts` turns it into a short block appended to
Carter's system prompt:

- Carter knows who leads the programme, and what they coach on.
- Carter stays Carter: it never speaks as the coach, never invents what they
  said, and never claims their authority.
- When the client needs the person rather than the app, Carter points at the
  booking link, then their email, then their name.
- The block is capped at 360 characters because the model's input budget is the
  tightest constraint in this app.

With no human coach, no block is added and nothing about Carter changes.

## Routes

| Route | Who | Job |
|---|---|---|
| `/coach-setup` | client | Choose the AI coach or add a human one; edit or remove them. |
| `/coach-invite?c=…` | client | Accept a coach from their invite link. |
| `/coach/studio` | coach | Their details, their colour and voice, and the invite link to copy. |
| `/coach` | coach | Home; the invite bar points at the studio until details are saved. |
