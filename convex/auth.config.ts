import { AuthConfig } from "convex/server";

// Sign-in is handled by Clerk. Set CLERK_JWT_ISSUER_DOMAIN on the Convex deployment to the
// Clerk Frontend API URL (https://<name>.clerk.accounts.dev), and turn on Clerk's Convex integration.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
