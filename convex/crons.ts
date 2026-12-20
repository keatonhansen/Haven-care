import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Run daily at 8:00 AM UTC — checks for overdue tasks, upcoming move-ins,
// stale e-sign requests, and incomplete documents, then sends in-app alerts.
crons.daily(
  "daily smart alerts",
  { hourUTC: 8, minuteUTC: 0 },
  internal.smartAlerts.runDailyAlerts,
);

// Daily at 13:20 UTC (6:20 AM Mountain): the EMAR Clinical Review Agent reviews yesterday's
// medication pass, only for communities where a nurse turned it on. One paid run per community.
crons.daily(
  "daily emar ai review",
  { hourUTC: 13, minuteUTC: 20 },
  internal.emarReviews.startScheduled,
);

// Daily at 13:23 UTC — Tech Support Resolver reviews the past day's staff issues. Skips (no run, no
// credits) when nobody submitted one.
crons.daily(
  "daily tech support digest",
  { hourUTC: 13, minuteUTC: 23 },
  internal.techSupport.startDailyDigest,
);

// Weekly (Mondays 9:23 UTC): the App Improvement Research Agent writes an improvement report.
// Each run costs AI credits; leaders can pause it on the Improvement Research page.
crons.weekly(
  "weekly app improvement research",
  { dayOfWeek: "monday", hourUTC: 9, minuteUTC: 23 },
  internal.improvementResearch.startScheduled,
);

// Weekly (Wednesdays 13:37 UTC): the Rules And Regulation Chief agent writes a compliance briefing.
// Off until a signed-in leader turns it on on the Regulation Watch page; each run costs AI credits.
crons.weekly(
  "weekly regulation check",
  { dayOfWeek: "wednesday", hourUTC: 13, minuteUTC: 37 },
  internal.regulationWatch.startScheduled,
);

// Weekly (Thursdays 14:41 UTC): the State Officer and Surveyor Research Assistant writes a survey
// readiness report. Off until a signed-in leader turns it on on the Surveyor Research page; each run costs AI credits.
crons.weekly(
  "weekly surveyor research",
  { dayOfWeek: "thursday", hourUTC: 14, minuteUTC: 41 },
  internal.surveyorResearch.startScheduled,
);

// Weekly (Tuesdays 14:13 UTC): the Human Resources Assistant writes an HR briefing.
// Off until a signed-in leader turns it on on the HR Assistant page; each run costs AI credits.
crons.weekly(
  "weekly hr briefing",
  { dayOfWeek: "tuesday", hourUTC: 14, minuteUTC: 13 },
  internal.hrAssistant.startScheduled,
);

// Weekly on Monday 14:00 UTC (morning in the US): Family Portal Agent writes each
// resident's family summary. One paid agent run per resident with news that week.
crons.weekly(
  "weekly family summaries",
  { dayOfWeek: "monday", hourUTC: 14, minuteUTC: 0 },
  internal.familyDigests.startWeekly,
);

// Daily at 13:47 UTC (6:47 AM Mountain): the Resident Checker reviews current resident records.
// Off until a signed-in leader turns it on on the Resident Checks page; each run costs AI credits.
crons.daily(
  "daily resident check",
  { hourUTC: 13, minuteUTC: 47 },
  internal.residentChecks.startScheduled,
);

// Daily at 14:11 UTC (morning in the US): the Future Teller writes a reading for each signed-in user who turned
// it on on the Future Teller page. One paid run per opted-in user per day; off for everyone by default.
crons.daily(
  "daily future readings",
  { hourUTC: 14, minuteUTC: 11 },
  internal.futureTeller.startDaily,
  {},
);

// Daily: the Social Media Content Assistant drafts today's post for the marketing director to review.
// Off until a signed-in leader or marketer turns it on on the Social Media page; each run costs AI credits.
// 6:29am Utah time in winter, so today's post is waiting when the marketing director starts the day.
crons.daily(
  "daily social media post",
  { hourUTC: 13, minuteUTC: 29 },
  internal.socialMedia.startScheduled,
);

// Daily at 13:53 UTC (6:53 AM Mountain): the Maintenance And Building Supervisor reviews open work orders and
// overdue preventive maintenance, one paid run per community where a signed-in lead turned it on.
crons.daily(
  "daily maintenance supervisor review",
  { hourUTC: 13, minuteUTC: 53 },
  internal.maintenanceSupervisor.startScheduled,
  {},
);

// Weekly (Fridays 14:27 UTC): the Dietetics And Food Services Advisor writes a dietary and kitchen briefing.
// Off until a signed-in user turns it on on the Dietary Advisor page; each run costs AI credits.
crons.weekly(
  "weekly dietetics review",
  { dayOfWeek: "friday", hourUTC: 14, minuteUTC: 27 },
  internal.dieteticsAdvisor.startScheduled,
);

export default crons;
