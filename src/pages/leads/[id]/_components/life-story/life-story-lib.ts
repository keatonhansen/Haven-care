import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";

export type LifeStoryView = NonNullable<FunctionReturnType<typeof api.lifeStory.forResident>>;
export type PendingSuggestion = LifeStoryView["pending"][number];
