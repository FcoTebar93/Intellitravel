import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadRootEnv } from "./load-env.js";

describe("loadRootEnv", () => {
  const previousCwd = process.cwd();
  const previousPort = process.env.PORT;
  let fixtureRoot: string | undefined;

  afterEach(() => {
    process.chdir(previousCwd);
    if (previousPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = previousPort;
    }
    if (fixtureRoot !== undefined) {
      rmSync(fixtureRoot, { recursive: true, force: true });
      fixtureRoot = undefined;
    }
  });

  it("loads the workspace .env after the working directory changes", () => {
    fixtureRoot = mkdtempSync(path.join(tmpdir(), "intellitravel-env-"));
    writeFileSync(
      path.join(fixtureRoot, "pnpm-workspace.yaml"),
      "packages: []\n",
    );
    writeFileSync(path.join(fixtureRoot, ".env"), "PORT=3999\n");

    const nested = path.join(fixtureRoot, "apps", "api", "src");
    mkdirSync(nested, { recursive: true });
    delete process.env.PORT;
    process.chdir(tmpdir());

    loadRootEnv(pathToFileURL(path.join(nested, "load-env.ts")).href);

    expect(process.env.PORT).toBe("3999");
  });
});
