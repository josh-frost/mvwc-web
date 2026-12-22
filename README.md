This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Local Development Data

`.env.local` points at the `production` Sanity dataset. To develop against sample content instead, use the `development` dataset:

```bash
npx sanity login                     # once, or when your session expires
npx sanity dataset create development --visibility public   # once
echo "NEXT_PUBLIC_SANITY_DATASET=development" > .env.development.local
npm run seed
```

`.env.development.local` only applies to `next dev`, so `next build` and Vercel keep using `production`. The local Studio at `/admin` will also edit the `development` dataset.

`npm run seed` loads the sample content in [`sanity/seed/seed.ts`](sanity/seed/seed.ts). It uses fixed document IDs, so re-running it resets the sample documents instead of duplicating them, and it refuses to run against `production`.

## Publishing Updates (Revalidation Webhook)

Pages and their Sanity data are cached. `<SanityLive />` refreshes that cache only when a visitor's open browser receives the change, so without a webhook, content published while nobody has the site open can stay stale indefinitely. A Sanity webhook calls `/api/revalidate` on every published change, which marks every page for refresh; each page re-renders with fresh content on its next visit.

The site reads published content through Sanity's CDN, which can lag a publish by several seconds. A page re-rendered in that window would keep the old content, so the route refreshes every page again 30 seconds later. Content can therefore take up to about 30 seconds to appear after publishing.

Sanity webhook (sanity.io/manage → API → Webhooks → Create webhook):

| Setting | Value |
| --- | --- |
| Name | Refresh site on publish |
| URL | `https://www.mountvernonwrestlingclub.com/api/revalidate` |
| Dataset | `production` |
| Trigger on | Create, Update, Delete |
| Filter | `_type != "newsletterSend"` |
| Projection | `{_type}` |
| HTTP method | POST |
| Drafts / Versions | Off (only published changes trigger) |
| Secret | The Production `SANITY_WEBHOOK_SECRET` (shared with the newsletter webhook) |

## Announcement Banner

**Announcement Banner** in the Studio controls a bar shown above the navigation on every page: a short message, an Info or Urgent style, an optional link, and an optional **Hide after** time. Visitors can dismiss it; it comes back for them whenever the announcement is edited and republished.

Dismissed or expired banners are hidden by a small inline script before the page paints (components/announcement-banner.tsx), so they don't flash; the client component also hides the banner at its expiry time if the page is left open.

## Calendar Feed and Map Links

The Schedule page offers the club's events as a calendar people can subscribe to, plus per-event **Add to calendar** and map links:

- **`/calendar.ics`**: subscribable feed of events from the last 90 days onward (practices aren't included; their times are free text). The **iPhone, Mac & Outlook** button opens it as `webcal://`, and **Google Calendar** opens Google's "add calendar" page. Subscribers see new, changed and deleted events on their app's next refresh: Apple and Outlook check every few hours, Google up to a day later. The feed is regenerated hourly and whenever content is published (the revalidation webhook above).
- **`/calendar/<event id>.ics`**: one event as a download for Apple Calendar or Outlook; the menu also has a prefilled Google Calendar link. Events without an end time get 2 hours.
- **Map links**: event and practice locations open Google Maps (the maps app on phones). Each has an optional **Address** field in the Studio; without one, the search is the location name plus the club's town from Contact Information (away events get no town added). Add an address whenever the name alone is ambiguous, e.g. "High School Wrestling Room".

Calendar links use the current deployment's URL, so on a local or preview build they point at that build. Google can't reach `localhost` or protected previews; test the Google subscribe option in production.

## Typed Sanity Queries (TypeGen)

GROQ queries are wrapped in `defineQuery()` (from `next-sanity`), and [Sanity TypeGen](https://www.sanity.io/docs/sanity-typegen) generates `sanity.types.ts` with a type for every document and every query result. `sanityFetch` and `sanityClient.fetch` pick those types up automatically, so there are no hand-written result types or `as` casts, and a renamed field or a typo in a query fails `tsc` instead of silently rendering nothing.

**After changing the schema (`sanity/schemaTypes`) or any query, run:**

```bash
npm run typegen
```

and commit the updated `sanity.types.ts`. (`schema.json` is an intermediate file and is gitignored.) The **Sanity types up to date** GitHub check fails a pull request if `sanity.types.ts` is stale.

Notes:
- Configuration lives under `typegen` in [`sanity.cli.ts`](sanity.cli.ts).
- Fetched strings are typed as `StegaString` (they may carry invisible visual-editing markers). They render like normal strings, but must be passed through `stegaClean()` before comparing them to fixed values.

## Newsletter Signup

The home page has an email signup with double opt-in. Signing up sends a confirmation email (from `coaches@mountvernonwrestlingclub.com`) with a signed link that expires in 72 hours; the subscriber is added to Resend only after pressing **Confirm subscription** on `/newsletter/confirm`. Newsletters are written and sent from Resend's **Broadcasts**, which handle unsubscribe links.

`coaches@mountvernonwrestlingclub.com` is a Google Workspace group (members: the coaches' own email addresses, posting allowed from anyone on the web), so replies to the confirmation email and newsletters reach the coaches. Resend can send from it because the domain is verified in Resend; receiving relies on the group.

Environment variables (set locally in `.env.local` / `.env.development.local`, and in Vercel for Production and Preview):

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend API key with **full access** (managing contacts isn't allowed with sending-only keys) |
| `RESEND_NEWSLETTER_SEGMENT_ID` | ID of the Resend segment confirmed subscribers join: **Newsletter** in Production, **Test** in Preview and locally |
| `NEWSLETTER_CONFIRMATION_SECRET` | Random string, at least 32 characters, used to sign confirmation links. Generate with `openssl rand -base64 32`. Use different values per environment. |

Spam protection: Vercel BotID (Basic) on the signup and confirm actions, a hidden honeypot field, a minimum time before submitting, and server-side validation. The response is identical whether or not an address is already subscribed.

### Emailing news posts to subscribers

Each post has an **Email this post to subscribers** checkbox (Newsletter tab, off by default). When a post with it ticked is published, a Sanity webhook calls `/api/newsletter/post-published`, which schedules a Resend broadcast to the newsletter segment **10 minutes later**. The email has the cover image, title, summary (the excerpt, or the start of the post) and a **Read the full post** link.

- **To stop a send:** in Resend, open **Broadcasts** and cancel the scheduled broadcast (named `News: <post title>`) before it goes out.
- **Once per post:** the first send creates a record document `newsletter-send.<post id>`. While it exists the post can't be emailed again, however often it's edited or republished. The post's **Emailed to subscribers** date is set for display, and the checkbox locks.
- **If scheduling fails** (e.g. Resend is down), the record is removed and Sanity retries the webhook. Republishing the post also retries. If a send ever gets stuck as `"sending"` (the function crashed mid-send), check Resend's Broadcasts first; if nothing was scheduled, delete the `newsletter-send.<post id>` document (Vision or `npx sanity documents delete`) and republish.

Additional environment variables, set in Vercel for **Production only**. Leave them unset in Preview: no webhook points at previews, and without `SANITY_WEBHOOK_SECRET` the route rejects every request, so a preview can never send. Set them in `.env.development.local` only when testing locally (with a separate token), where sends go to the Test segment.

| Variable | Value |
| --- | --- |
| `SANITY_WEBHOOK_SECRET` | Random string used to sign webhook requests; the same value goes in the Sanity webhook's **Secret**. Generate with `openssl rand -base64 32`. |
| `SANITY_API_WRITE_TOKEN` | Sanity API token with the **Editor** role (sanity.io/manage → API → Tokens), used to record sends. Server-only. A Contributor token can't work: it can only write drafts. |

Sanity webhook (sanity.io/manage → API → Webhooks → Create webhook):

| Setting | Value |
| --- | --- |
| Name | Email published posts |
| URL | `https://www.mountvernonwrestlingclub.com/api/newsletter/post-published` |
| Dataset | `production` |
| Trigger on | Create, Update |
| Filter | `_type == "post" && emailSubscribers == true && !defined(newsletterEmailedAt)` |
| Projection | `{_id}` |
| HTTP method | POST |
| Drafts / Versions | Off (only published posts trigger) |
| Secret | The Production `SANITY_WEBHOOK_SECRET` |

The route only trusts the signed `_id` and re-reads the post itself, ignores drafts, and skips posts without the checkbox, so the filter is a first line of defense rather than the only one.

## Dependency Overrides

`overrides` in `package.json` lifts a few transitive packages to their patched releases (same major version, except minimatch and tar) where a dependency still pins a vulnerable one. They come from the Sanity CLI/Studio build tooling and `@tailwindcss/typography`, not code that runs on the live site:

| Override | Pulled in by |
| --- | --- |
| `js-yaml@^3` → `^3.15.2`, `smol-toml@^1` → `^1.9.1` | `sanity` → `@sanity/cli` → `@vercel/frameworks` |
| `undici@^7` → `^7.30.2` | `sanity` → `@sanity/cli` → `@module-federation/dts-plugin` |
| `postcss-selector-parser@^6` → `^6.1.6` | `@tailwindcss/typography` |
| `minimatch@^10` → `^11.0.1` | `sanity` → `@sanity/cli` → `@oclif/core`, and `typescript-eslint`. Only v11 has the fix; both call just `minimatch(path, pattern)`, which v11 keeps, so the major bump is safe. |
| `tar@^7` → `^8.0.2` | `sanity` → `@sanity/cli` → `skills`, which still requires tar 7. It makes one `tar.x()` call whose options tar 8 still supports. |
| `ws@^8` → `^8.23.0` | `sanity` → `@sanity/cli` → `@sanity/workbench-cli` → `@module-federation/dts-plugin`, which pins `ws` exactly at a vulnerable 8.21.3 (same major, patch fix only). |

Remove an override once `npm ls <package>` shows the parent already depends on a patched version. The `@types/react` overrides keep type versions in step with the pinned React.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
