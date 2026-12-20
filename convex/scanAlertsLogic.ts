// Pure rules for deciding when an arriving scan or fax deserves an alert.

export type AwaitedLike = { _id: string; target: string; status: string };

/**
 * Which awaited document a scan fulfils. Same document type wins; when the reader
 * couldn't tell the type and only one thing is awaited for this person, that one is it.
 */
export function pickAwaited<T extends AwaitedLike>(waiting: T[], target: string | undefined): T | null {
  const open = waiting.filter((a) => a.status === "waiting");
  if (target) return open.find((a) => a.target === target) ?? null;
  return open.length === 1 ? open[0] : null;
}

/** What's on file today for the spot a scan would be filed to. */
export type OnFile =
  | { kind: "cert"; status: "current" | "expiring_soon" | "expired" | "pending" | null }
  | { kind: "staff_file"; count: number }
  | { kind: "resident_doc"; required: boolean; status: "not_started" | "sent" | "signed" | "received" | "na" | null; hasFile: boolean };

/** A short reason the record is missing this document, or null when nothing is missing. */
export function missingReason(onFile: OnFile): string | null {
  switch (onFile.kind) {
    case "cert":
      if (onFile.status === null) return "None on file";
      if (onFile.status === "expired") return "The one on file is expired";
      if (onFile.status === "expiring_soon") return "The one on file expires soon";
      if (onFile.status === "pending") return "On file without a copy or date";
      return null;
    case "staff_file":
      return onFile.count === 0 ? "None on file" : null;
    case "resident_doc":
      if (!onFile.required || onFile.status === "na") return null;
      if (onFile.hasFile || onFile.status === "signed" || onFile.status === "received") return null;
      return "Required and still missing";
  }
}

/** Plain-language notification text. */
export function alertText(a: { kind: "awaited" | "missing"; label: string; personName: string; fromWhom?: string; detail?: string; source: string }) {
  const via = a.source === "fax" ? "fax" : a.source === "scan" ? "printer scan" : "scan";
  if (a.kind === "awaited") {
    return {
      title: `Arrived: ${a.label}`,
      body: `The ${a.label.toLowerCase()} for ${a.personName}${a.fromWhom ? ` from ${a.fromWhom}` : ""} came in by ${via}. Review and file it in the Scan Inbox.`,
    };
  }
  return {
    title: `Missing document received: ${a.label}`,
    body: `A ${via} looks like the ${a.label.toLowerCase()} for ${a.personName}${a.detail ? ` (${a.detail.toLowerCase()})` : ""}. Review and file it in the Scan Inbox.`,
  };
}
