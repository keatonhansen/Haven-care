import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { CATEGORY_LABELS, STATUS_LABELS } from "@/convex/councilLogic.ts";
import { displayDate } from "@/lib/day.ts";
import { exportSectionsPDF, type ReportSection } from "@/lib/survey-export.ts";
import { timeLabel } from "./council.ts";

type Concern = Doc<"council_concerns">;

const concernRows = (rows: Concern[], withMeeting: boolean) =>
  rows.map((c) => [
    ...(withMeeting ? [displayDate(c.meetingDate)] : []),
    c.concern,
    CATEGORY_LABELS[c.category],
    c.ownerName ?? "",
    c.dueDate ? displayDate(c.dueDate) : "",
    STATUS_LABELS[c.status],
    c.response ?? "",
  ]);

const HEAD = ["Concern", "Category", "Owner", "Due", "Status", "Response"];

/** PDF of one meeting: agenda, old business, concerns, attendance and minutes. */
export async function printMeeting(input: {
  meeting: Doc<"council_meetings">;
  attendees: { name: string }[];
  concerns: Concern[];
  oldBusiness: Concern[];
  locationName: string;
}) {
  const { meeting, attendees, concerns, oldBusiness, locationName } = input;
  const when = [displayDate(meeting.meetingDate), timeLabel(meeting.startTime), meeting.place].filter(Boolean).join(" · ");
  const sections: ReportSection[] = [
    {
      title: "Old business",
      summary: [`${oldBusiness.length} open concern(s) carried forward`],
      head: ["Raised", ...HEAD],
      body: concernRows(oldBusiness, true),
      emptyText: "No open concerns from earlier meetings",
    },
    {
      title: "Concerns raised",
      summary: [`${concerns.length} concern(s)`, meeting.agenda ? `New business: ${meeting.agenda}` : "No new business listed"],
      head: HEAD,
      body: concernRows(concerns, false),
      emptyText: "No concerns logged",
    },
    {
      title: "Attendance and minutes",
      summary: [
        `${attendees.length} resident(s) present`,
        meeting.otherAttendees ? `Staff and guests: ${meeting.otherAttendees}` : "",
      ].filter(Boolean),
      head: ["Residents present", "Minutes"],
      body: meeting.status === "held" ? [[attendees.map((a) => a.name).join(", "), meeting.minutes ?? ""]] : [],
      emptyText: "Minutes not recorded yet",
    },
  ];
  await exportSectionsPDF(`Resident council meeting, ${displayDate(meeting.meetingDate)}`, `${locationName} · ${when}`, sections,
    meeting.recordedByName ?? meeting.createdByName, { kicker: "Resident council", continuous: true });
}
