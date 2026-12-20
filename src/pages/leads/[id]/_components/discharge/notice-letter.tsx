import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import { format } from "date-fns";
import { CONFERENCE_REQUEST_DAYS } from "@/convex/dischargeLogic.ts";

type Data = NonNullable<FunctionReturnType<typeof api.dischargeNotices.listForLead>>;
export type DischargeNotice = Data["notices"][number];
type Facility = Data["facility"];

const longDay = (d: string) => format(new Date(`${d}T12:00:00`), "MMMM d, yyyy");

/** Plain-language letter for the resident and responsible person. Only visible when printing. */
export default function NoticeLetter({ notice, facility }: { notice: DischargeNotice; facility: Facility }) {
  const title = notice.facilityInitiated ? "Notice of Transfer or Discharge" : "Confirmation of Move-Out";
  return (
    <div className="print-area hidden print:block bg-white text-black p-10 text-[12pt] leading-relaxed font-serif">
      <p className="font-bold text-[14pt]">{facility.name}</p>
      {facility.address && <p>{facility.address}</p>}
      {facility.phone && <p>{facility.phone}</p>}
      <p className="pt-6">{longDay(notice.noticeDate)}</p>
      <p className="pt-4">To: {notice.deliveredTo}</p>
      <p>Re: {notice.residentName}</p>
      <h1 className="pt-6 pb-2 text-[16pt] font-bold">{title}</h1>
      <p>
        This letter is to let you know that {notice.residentName} will be {notice.facilityInitiated ? "transferred or discharged" : "moving out"} from {facility.name} on{" "}
        <strong>{longDay(notice.effectiveDate)}</strong>.
      </p>
      <p className="pt-3"><strong>Reason:</strong> {notice.reasonLabel}. {notice.reasonDetails}</p>
      {notice.shortNoticeReason && (
        <p className="pt-3">This notice is shorter than 30 days because of the resident&apos;s circumstances, as allowed by Utah rule R432-270-11.</p>
      )}
      <p className="pt-3"><strong>Where the resident will go:</strong> {notice.destination || "Not yet known. We will help find a safe placement."}</p>
      {notice.facilityInitiated && (
        <>
          <p className="pt-3">
            <strong>Your right to a conference:</strong> You or the resident may ask for an informal conference to talk about this decision. Please ask within{" "}
            {CONFERENCE_REQUEST_DAYS} calendar days of receiving this notice (by {longDay(notice.conferenceDeadline)}). You may bring anyone you wish.
          </p>
          <p className="pt-3"><strong>Help and advocacy:</strong> You may contact the Long-Term Care Ombudsman for free help:</p>
          <p className="pl-6">{notice.ombudsmanContact}</p>
        </>
      )}
      <p className="pt-3">We will help prepare the resident for a safe and orderly move. Please contact us with any questions.</p>
      <p className="pt-10">______________________________</p>
      <p>{notice.createdByName}, {facility.name}</p>
      <p className="pt-8 text-[10pt]">
        Delivered {notice.deliveryMethod === "hand" ? "by hand" : `by certified mail${notice.certifiedMailNumber ? ` (#${notice.certifiedMailNumber})` : ""}`} on {longDay(notice.noticeDate)}.
        Received by: ______________________ Date: __________
      </p>
    </div>
  );
}
