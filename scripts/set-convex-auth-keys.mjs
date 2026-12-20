// One-time setup for Convex Auth: makes a signing key pair and stores it on the Convex deployment
// that .env.local points at. Run from the repo root: node scripts/set-convex-auth-keys.mjs
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString().trimEnd().replace(/\n/g, " ");
const jwk = publicKey.export({ format: "jwk" });
const jwks = JSON.stringify({ keys: [{ use: "sig", ...jwk }] });

const convexCli = "node_modules/convex/bin/main.js";
for (const [name, value] of [["JWT_PRIVATE_KEY", pkcs8], ["JWKS", jwks]]) {
  execFileSync(process.execPath, [convexCli, "env", "set", name, "--", value], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`set ${name}`);
}
