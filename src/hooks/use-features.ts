import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { featureForPath, type FeatureKey } from "@/convex/featuresLogic.ts";
import { useHomeCommunity } from "./use-home-community.ts";

/** Which optional sections are on for the community this person is working in. */
export function useFeatures() {
  const { me, homeId } = useHomeCommunity();
  const features = useQuery(api.features.mine, me?.role ? { locationId: homeId } : "skip");
  // Until loaded, treat everything as on so the sidebar doesn't flicker
  const isOn = (key: FeatureKey) => features?.[key] ?? true;
  return {
    loaded: features !== undefined,
    isOn,
    /** The section a path belongs to, when that section is turned off */
    offFeatureFor: (path: string): FeatureKey | null => {
      const key = featureForPath(path);
      return key && !isOn(key) ? key : null;
    },
  };
}
