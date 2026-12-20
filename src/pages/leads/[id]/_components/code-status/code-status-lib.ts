import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";

export type CodeStatusView = NonNullable<FunctionReturnType<typeof api.codeStatus.forResident>>;
export type DirectiveForm = CodeStatusView["forms"][number];
