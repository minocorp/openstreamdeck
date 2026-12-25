import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

const name = "mino-openstreamdeck-site";

export default defineConfig({
  worker: {
    name,
    compatibilityDate: "2026-12-01",
    // minocorp/infra connects the domain.
    workersDev: false,
    entrypoint,
    assets: {
      htmlHandling: "drop-trailing-slash",
      notFoundHandling: "404-page",
      runWorkerFirst: ["/relay/*", "/download/*", "/p", "/og/p"],
    },
    env: {
      ASSETS: bindings.assets(),
      ROOMS: bindings.durableObject({ worker: name, exportName: "Room" }),
      // Requests from one address to the relay, and to downloads, in a minute.
      LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 60, period: 60 } }),
    },
    exports: { Room: exports.durableObject({ storage: "sqlite" }) },
  },
});
