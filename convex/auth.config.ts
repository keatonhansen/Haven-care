import { AuthConfig } from "convex/server";

// Two ways to sign in; the web app picks one with VITE_AUTH_PROVIDER.
// - Clerk (default): set CLERK_JWT_ISSUER_DOMAIN on the Convex deployment to the Clerk Frontend API
//   URL (https://<name>.clerk.accounts.dev), and turn on Clerk's Convex integration.
// - Convex Auth (fallback, no outside account): needs JWT_PRIVATE_KEY and JWKS on the deployment
//   (run `npx @convex-dev/auth` once to set them). Tokens are issued by this deployment's site URL.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
    {
      domain: process.env.CONVEX_SITE_URL!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
