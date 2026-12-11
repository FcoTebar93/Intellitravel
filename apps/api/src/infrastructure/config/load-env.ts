import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceMarker = "pnpm-workspace.yaml";

export function findWorkspaceRoot(startDir: string): string {
  let dir = startDir;

  while (true) {
    if (existsSync(path.join(dir, workspaceMarker))) {
      return dir;
    }

    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error("Intellitravel workspace root not found");
    }

    dir = parent;
  }
}

export function loadRootEnv(moduleUrl: string = import.meta.url): void {
  const start = path.dirname(fileURLToPath(moduleUrl));
  const root = findWorkspaceRoot(start);
  const envFile = path.join(root, ".env");

  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}
