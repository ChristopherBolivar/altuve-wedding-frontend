# Altuve Wedding guest frontend

Static site for the guest-facing Altuve Wedding pages. The home page says
“Hello world.” Visit `/invites/<invitation-code>` to see the invited guest's
full name and optional display name. Get the permanent code from **Show QR** in the admin dashboard.

## Cloudflare

Create a separate Worker connected to this repository's `main` branch.
Use the repository root and the checked-in Wrangler config. No build is
required. Workers Static Assets handles direct visits to invitation URLs through the SPA fallback in `wrangler.jsonc`.

The planned domain is `altuve.chrisbolivar.dev`. Supabase must allow
the exact guest-site origin before the hosted name lookup can load.

On a valid invitation, the guest sees a black-and-white, one-question-at-a-time
RSVP. Attending, declining, and tentative are radio choices. Follow-up
questions depend on the response and any plus-one or meal options. A wish and
selfie are required in this frontend flow before submitting. The existing
Supabase endpoints are unchanged.

The frontend Worker serves `/wedding-details` on the same origin and reads the
public wedding content for the ceremony date and venue. If an explicit ceremony
event is absent, it uses the wedding date from the hero settings. Set those
values under **Wedding content** in the admin dashboard.
