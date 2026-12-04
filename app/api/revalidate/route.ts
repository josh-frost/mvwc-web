import type { NextRequest } from "next/server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { parseBody } from "next-sanity/webhook";

// Called by a Sanity webhook whenever published content changes (setup in README).
//
// Pages and their Sanity fetches are cached. <SanityLive /> only refreshes that cache
// when a visitor's open browser receives the change, so content published while
// nobody has the site open would otherwise stay stale. The site is small, so any
// change refreshes every page; each page re-renders on its next visit.

// next-sanity's sanityFetch always reads published content through Sanity's CDN, which can
// lag a publish by several seconds. A page re-rendered in that window caches the old content
// with no expiry (seen 2026-12-04: a result published at 15:21:27 was missing from a render at
// 15:21:33). So refresh once more after the CDN has caught up. (Refreshes queued inside after()
// are applied only when its callback finishes, so a single delayed one is all it can do.)
const FOLLOW_UP_DELAY_MS = 30_000;

// Leaves room for the follow-up, which runs after the response is sent.
export const maxDuration = 60;

function refreshAllPages() {
  revalidatePath("/", "layout");
}

export async function POST(request: NextRequest) {
  const secret = process.env.SANITY_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[revalidate] SANITY_WEBHOOK_SECRET is not set");
    return Response.json({ outcome: "not configured" }, { status: 500 });
  }

  try {
    // Also waits ~3 seconds for Sanity to settle; usually enough, but not always (see above).
    const { isValidSignature, body } = await parseBody<{ _type?: string }>(request, secret, true);
    if (!isValidSignature) return Response.json({ outcome: "invalid signature" }, { status: 401 });
    refreshAllPages();
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, FOLLOW_UP_DELAY_MS));
      refreshAllPages();
    });
    return Response.json({ outcome: "revalidated", type: body?._type ?? null });
  } catch {
    return Response.json({ outcome: "invalid body" }, { status: 400 });
  }
}
