# Altuve Wedding guest frontend

Static site for the guest-facing Altuve Wedding pages. The home page says
“Hello world.” Visit `/invites/<invitation-code>` to see the invited guest's
name. Get the permanent code from **Show QR** in the admin dashboard.

## Cloudflare

Create a separate Worker connected to this repository's `main` branch.
Use the repository root and the checked-in Wrangler config. No build is
required. If using Cloudflare Pages instead, choose no framework, leave the
build command blank, and publish the repository root.

The planned domain is `altuve-2027.chrisbolivar.dev`. Supabase must allow
the exact guest-site origin before the hosted name lookup can load.
