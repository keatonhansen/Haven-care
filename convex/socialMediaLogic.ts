// Pure helpers for the Social Media Content Assistant agent, kept apart so they can be unit tested.

/** Who may open the page, start a run, or turn the weekly plan on: leaders and the marketing team. */
export const SOCIAL_MEDIA_ROLES = ["admin", "corporate", "marketing"] as const;

export function canUseSocialMedia(role: string | undefined): boolean {
  return role !== undefined && (SOCIAL_MEDIA_ROLES as readonly string[]).includes(role);
}

/**
 * What the agent is asked on every run: one post for the given day, ready for the marketing director.
 * `day` is a readable date such as "Monday, December 21, 2026", so posts fit the weekday and season.
 */
export function socialDailyPrompt(day: string): string {
  return [
    `You are a top-tier social media strategist. Today is ${day}. Create today's post for our senior living communities`,
    "(assisted living Type I and Type II, some with secure memory care units, in Utah). The goal is reach and shares:",
    "help it go viral while staying warm, respectful and on-brand.",
    "Step 1, research: if you can search the web, look up what is trending right now on TikTok, Instagram Reels and Facebook",
    "(trending sounds, formats, memes, challenges, hashtags), today's holidays and awareness days, and Utah or local news and events.",
    "Prefer trends from the last 7 days and name your sources. If you cannot search, say so and use evergreen proven formats.",
    "Step 2, pick the single best trend to ride and adapt it to senior living (seniors joining a trend, staff behind the scenes,",
    "generational reactions, wisdom from elders, before/after, day-in-the-life). Avoid anything mocking, risky or controversial.",
    "Reply in Markdown with these sections:",
    "## Trend watch: 3 to 5 current trends with why each is hot and a source link.",
    "## Today's pick: the trend chosen and why it can spread.",
    "## Hook: 3 scroll-stopping first lines or on-screen text options for the first 2 seconds.",
    "## Short video (TikTok / Reels / Shorts): a shot-by-shot script under 30 seconds, on-screen text, and the trending sound to use.",
    "## Instagram caption with 8 to 12 hashtags (mix of trending, niche and local).",
    "## Facebook post written for adult children of seniors, ending with a question that invites comments.",
    "## LinkedIn post (short, for staff hiring and referral partners).",
    "## Engagement plan: best time to post today in Mountain Time, a pinned comment, a call to share or tag, and one story or poll idea.",
    "## Why it works: one line on the viral levers used (emotion, humor, surprise, nostalgia, relatability).",
    "Never include resident names, faces of residents without consent, or any health or care details: privacy comes first.",
    "Everything must be ready to copy and paste. The marketing director will review and approve it before it is posted.",
  ].join(" ");
}

/** Where a drafted post is in the marketing director's review. */
export const REVIEW_STATES = ["needs_review", "changes_requested", "approved", "posted"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** Allowed review moves. A post can only be marked posted once approved; each step can be undone. */
const REVIEW_MOVES: Record<ReviewState, readonly ReviewState[]> = {
  needs_review: ["approved", "changes_requested"],
  changes_requested: ["needs_review", "approved"],
  approved: ["posted", "needs_review", "changes_requested"],
  posted: ["approved"],
};

export function canMoveReview(from: ReviewState, to: ReviewState): boolean {
  return REVIEW_MOVES[from].includes(to);
}

export const MAX_POST_LENGTH = 10000;

/**
 * A sentence the page can show for a failed run or a refused start. The agent's own `message` is written
 * for developers, so the page only ever sees one of these.
 */
export function friendlySocialError(code: string | null | undefined): string {
  switch (code) {
    case "sign_in_required":
      return "Sign in to run the social media assistant.";
    case "thread_busy":
      return "A content plan is still finishing. Try again in a minute.";
    case "end_user_rate_limited":
    case "agent_daily_limit_reached":
    case "rate_limited":
      return "The social media assistant has done a lot of work recently. Try again later.";
    case "out_of_credits":
      return "The social media assistant is paused because the AI credits ran out. Add credits, then try again.";
    case "agent_not_found":
    case "agent_unavailable":
    case "hercules_auth_required":
    case "client_upgrade_required":
    case "invalid_request":
    case "invalid_api_key":
      return "The social media assistant is not available right now.";
    default:
      return "The content plan didn't finish. Run it again.";
  }
}

/** A capped run still has useful posts; say why the plan may be short. */
export function socialCappedNote(reason: string | null | undefined): string {
  if (reason === "output") return "The plan hit its length limit, so the last post may be cut off.";
  return "The assistant stopped early at its time or cost limit, so this plan may be incomplete.";
}

/** The daily job runs only when a signed-in person turned it on and the last run has ended. */
export function shouldStartDailySocialPost(args: { enabled: boolean; runInProgress: boolean }): boolean {
  return args.enabled && !args.runInProgress;
}
