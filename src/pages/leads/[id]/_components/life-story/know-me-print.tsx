import { knowMeLines } from "@/convex/lifeStoryLogic.ts";
import type { LifeStoryView } from "./life-story-lib.ts";

/** Print-only one-page "Know me" card for the room, med cart or care binder. */
export default function KnowMePrint({ view }: { view: LifeStoryView }) {
  const { resident, story } = view;
  const lines = knowMeLines(story?.sections ?? {}, 420);
  const name = story?.preferredName ? `${story.preferredName} (${resident.name})` : resident.name;
  return (
    <div className="print-area hidden print:block bg-white text-black p-10 text-[13px] leading-relaxed">
      <div className="border-b-2 border-black pb-3 mb-5">
        <p className="text-xs uppercase tracking-[0.2em]">Get to know me</p>
        <h1 className="text-3xl font-bold">{name}</h1>
        <p>{[resident.unitNumber && `Apt ${resident.unitNumber}`, resident.locationName].filter(Boolean).join(" · ")}</p>
      </div>
      {(resident.allergies || resident.dietaryRestrictions) && (
        <p className="mb-4 border border-black p-2">
          {resident.allergies && <><strong>Allergies:</strong> {resident.allergies}. </>}
          {resident.dietaryRestrictions && <><strong>Diet:</strong> {resident.dietaryRestrictions}.</>}
        </p>
      )}
      <div className="grid grid-cols-2 gap-x-8 gap-y-4">
        {lines.map((l) => (
          <section key={l.key} className="break-inside-avoid">
            <h2 className="font-bold uppercase text-xs tracking-wide border-b border-gray-400 mb-1">{l.label}</h2>
            <p className="whitespace-pre-wrap">{l.text}</p>
          </section>
        ))}
      </div>
      {lines.length === 0 && <p>No life story has been written yet.</p>}
    </div>
  );
}
