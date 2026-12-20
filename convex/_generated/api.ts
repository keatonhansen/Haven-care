// Stand-in so typecheck and tests run without a Convex deployment.
// `npx convex dev` replaces this folder with real generated code.
import { anyApi, componentsGeneric } from "convex/server";
export const api: any = anyApi;
export const internal: any = anyApi;
export const components: any = componentsGeneric();
