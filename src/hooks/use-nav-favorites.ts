import { useMutation, useQuery, useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { toggled, moved } from "@/convex/navFavoritesLogic.ts";

const errorMessage = (e: unknown) =>
  e instanceof ConvexError && typeof e.data?.message === "string" ? e.data.message : "Couldn't update your starred pages";

/** The person's starred pages, with instant star/unstar and reordering. */
export function useNavFavorites() {
  const { isAuthenticated } = useConvexAuth();
  const paths = useQuery(api.navFavorites.mine, isAuthenticated ? {} : "skip");
  const toggleMut = useMutation(api.navFavorites.toggle).withOptimisticUpdate((store, { path }) => {
    const cur = store.getQuery(api.navFavorites.mine, {});
    if (cur) store.setQuery(api.navFavorites.mine, {}, toggled(cur, path));
  });
  const moveMut = useMutation(api.navFavorites.move).withOptimisticUpdate((store, { path, direction }) => {
    const cur = store.getQuery(api.navFavorites.mine, {});
    if (cur) store.setQuery(api.navFavorites.mine, {}, moved(cur, path, direction));
  });
  const list = paths ?? [];
  return {
    loaded: paths !== undefined,
    paths: list,
    isStarred: (path: string) => list.includes(path),
    toggle: (path: string) => toggleMut({ path }).catch((e: unknown) => toast.error(errorMessage(e))),
    move: (path: string, direction: -1 | 1) => moveMut({ path, direction }).catch((e: unknown) => toast.error(errorMessage(e))),
  };
}
