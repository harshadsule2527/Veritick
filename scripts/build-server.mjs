// Bundles the Express server. NODE_ENV is pinned to "production" so a built server can never
// start the Vite dev middleware or relax the production security settings.
import { build } from "esbuild";

await build({
  entryPoints: ["server.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  sourcemap: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  outfile: "dist/server.cjs",
});
console.log("Built dist/server.cjs");
