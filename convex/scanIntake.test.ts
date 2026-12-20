import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { attachmentProblem, communityAddress, detectSource, paperworkAttachments, parsePostmarkInbound, safeEqual } from "./scanIntakeLogic";

const pdf = btoa("%PDF-1.4 test");

const postmark = (overrides: Record<string, unknown> = {}) => ({
  MessageID: "msg-1",
  From: "printer@lehi.example.com",
  FromFull: { Email: "printer@lehi.example.com", Name: "Lobby Printer" },
  Subject: "Scanned from Lobby Printer",
  MailboxHash: "",
  ToFull: [{ Email: "abc+tok@inbound.postmarkapp.com", MailboxHash: "tok" }],
  Attachments: [{ Name: "scan001.pdf", Content: pdf, ContentType: "application/pdf", ContentLength: 13 }],
  ...overrides,
});

describe("inbound email parsing", () => {
  it("reads the community code, sender and attachments", () => {
    const email = parsePostmarkInbound(postmark());
    expect(email).toMatchObject({ messageId: "msg-1", mailboxHash: "tok", fromName: "Lobby Printer", subject: "Scanned from Lobby Printer" });
    expect(email?.attachments[0]).toMatchObject({ name: "scan001.pdf", contentType: "application/pdf", inline: false });
    expect(parsePostmarkInbound("nope")).toBeNull();
  });
  it("skips signature logos but keeps real photos", () => {
    const list = [
      { name: "logo.png", contentType: "image/png", base64: "x", bytes: 3000, inline: true },
      { name: "page.jpg", contentType: "image/jpeg", base64: "x", bytes: 400_000, inline: true },
      { name: "doc.pdf", contentType: "application/pdf", base64: "x", bytes: 100, inline: false },
    ];
    expect(paperworkAttachments(list).map((a) => a.name)).toEqual(["page.jpg", "doc.pdf"]);
  });
  it("tells faxes from printer scans and flags unreadable files", () => {
    expect(detectSource({ subject: "Fax from 801-555-1212", fromAddress: "x@y.com", fromName: "" }, "a.pdf")).toBe("fax");
    expect(detectSource({ subject: "Scan", fromAddress: "printer@y.com", fromName: "" }, "a.pdf")).toBe("scan");
    expect(attachmentProblem("image/tiff", 10)).toMatch(/TIFF/);
    expect(attachmentProblem("application/pdf", 6 * 1024 * 1024)).toMatch(/5 MB/);
    expect(attachmentProblem("application/pdf", 100)).toBeNull();
  });
  it("builds each community's address and compares keys safely", () => {
    expect(communityAddress("abc@inbound.postmarkapp.com", "tok")).toBe("abc+tok@inbound.postmarkapp.com");
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi" }));
  const asUser = async (subject: string, role: "admin" | "front_desk") => {
    const who = t.withIdentity({ subject, name: subject });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role, locationId, name: subject }));
    return who;
  };
  const admin = await asUser("Ann Admin", "admin");
  const desk = await asUser("Dee Desk", "front_desk");
  await admin.mutation(api.scanIntake.start, {});
  const { webhookKey } = (await t.run((ctx) => ctx.db.query("scan_intake_settings").first()))!;
  const { token } = (await t.run((ctx) => ctx.db.query("scan_intake_mailboxes").first()))!;
  const post = (body: object, key = webhookKey) =>
    t.fetch(`/scan-intake?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { t, locationId, admin, desk, token, post };
}

describe("printer and fax intake", () => {
  it("only admins can connect it, and only they see the secret link", async () => {
    const { admin, desk } = await setup();
    await expect(desk.mutation(api.scanIntake.start, {})).rejects.toThrow(/Only administrators/);
    await admin.mutation(api.scanIntake.saveInboundAddress, { address: "abc@inbound.postmarkapp.com" });
    const adminView = await admin.query(api.scanIntake.status, {});
    const deskView = await desk.query(api.scanIntake.status, {});
    expect(adminView?.webhookUrl).toMatch(/\/scan-intake\?key=/);
    expect(deskView?.webhookUrl).toBeNull();
    expect(deskView?.address).toMatch(/^abc\+[a-z0-9]+@inbound\.postmarkapp\.com$/);
  });

  it("puts an emailed fax in the right community's inbox once", async () => {
    const { t, locationId, admin, token, post } = await setup();
    const body = postmark({ Subject: "Fax received from 801-555-0100", ToFull: [{ Email: `abc+${token}@inbound.postmarkapp.com`, MailboxHash: token }] });
    expect((await post(body)).status).toBe(200);
    expect((await post(body)).status).toBe(200); // Postmark retry

    const rows = await t.run((ctx) => ctx.db.query("scan_inbox").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ locationId, source: "fax", sender: "Lobby Printer", fileName: "scan001.pdf", status: "reading" });
    const records = await admin.query(api.scanIntake.records, { paginationOpts: { numItems: 10, cursor: null }, source: "fax" });
    expect(records.page).toHaveLength(1);
    expect((await admin.query(api.scanIntake.records, { paginationOpts: { numItems: 10, cursor: null }, source: "app" })).page).toHaveLength(0);
  });

  it("rejects a wrong key and records emails that brought nothing", async () => {
    const { t, admin, token, post } = await setup();
    expect((await post(postmark(), "wrong")).status).toBe(403);
    await post(postmark({ MessageID: "m2", MailboxHash: token, Attachments: [] }));
    await post(postmark({ MessageID: "m3", MailboxHash: "unknown" }));
    expect(await t.run((ctx) => ctx.db.query("scan_inbox").collect())).toHaveLength(0);
    const problems = await admin.query(api.scanIntake.problems, {});
    expect(problems.map((p) => p.problem)).toEqual(["No document was attached"]);
  });

  it("keeps a TIFF fax but marks it as needing a look", async () => {
    const { t, token, post } = await setup();
    await post(postmark({ MailboxHash: token, Attachments: [{ Name: "fax.tif", Content: pdf, ContentType: "image/tiff", ContentLength: 13 }] }));
    const [row] = await t.run((ctx) => ctx.db.query("scan_inbox").collect());
    expect(row).toMatchObject({ status: "failed", source: "fax" });
    expect(row.error).toMatch(/TIFF/);
  });

  it("ignores direct calls to the receiver without a known community", async () => {
    const { t } = await setup();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    await t.mutation(internal.scanIntake.receive, {
      messageId: "m9", locationId: null, source: "scan", sender: "x", subject: "", files: [{ storageId, fileName: "a.pdf", mimeType: "application/pdf" }],
    });
    expect(await t.run((ctx) => ctx.storage.getUrl(storageId))).toBeNull();
  });
});
