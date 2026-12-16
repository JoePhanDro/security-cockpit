import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadConfig() {
  const file = process.env.COCKPIT_CONFIG || path.join(ROOT, "cockpit.config.json");
  if (!fs.existsSync(file)) {
    throw new Error(`cockpit.config.json fehlt – bitte ./scripts/setup.sh ausführen (${file})`);
  }
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  c.cockpitFolder ??= "Cockpit";
  c.port ??= 3000;
  c.repoCacheMinutes ??= 10;
  c.runner ??= { cmd: "opencode", args: ["run", "--agent", "{agent}", "{prompt}"], timeoutMinutes: 20 };
  c.vaultRoot = process.env.COCKPIT_VAULT || c.vaultRoot;
  c.cockpitDir = path.join(c.vaultRoot, c.cockpitFolder);
  return c;
}
