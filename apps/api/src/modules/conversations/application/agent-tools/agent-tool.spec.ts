import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import { buildTrip } from "../../../itineraries/itineraries.testing.js";
import {
  AgentToolRegistry,
  defineAgentTool,
  type AgentToolContext,
} from "./agent-tool.js";
import {
  agentToolNames,
  createAgentToolRegistry,
  type AgentToolDependencies,
} from "./agent-tools.js";

function context(): AgentToolContext {
  return {
    trip: buildTrip(),
    question: "hola",
    knownPlaceIds: new Set(),
    itineraryStopIds: new Set(),
    itineraryStopNames: new Set(),
  };
}

const echo = defineAgentTool({
  name: "echo",
  description: "Echoes a number.",
  inputSchema: z.strictObject({ value: z.number().int().min(1).max(9) }),
  outputSchema: z.object({ doubled: z.number() }),
  execute: (input) => Promise.resolve({ doubled: input.value * 2 }),
  summarize: (output) => `Doble: ${output.doubled}`,
});

describe("AgentToolRegistry", () => {
  it("runs an allowlisted tool with valid input and validated output", async () => {
    const registry = new AgentToolRegistry([echo]);

    await expect(
      registry.run("echo", { value: 4 }, context()),
    ).resolves.toMatchObject({
      ok: true,
      tool: "echo",
      output: { doubled: 8 },
      summary: "Doble: 8",
      plannerSummary: "Doble: 8",
      sources: [],
      empty: false,
    });
  });

  it("rejects tools that are not registered without executing anything", async () => {
    const execute = vi.fn(() => Promise.resolve({ doubled: 1 }));
    const registry = new AgentToolRegistry([
      defineAgentTool({ ...echoDefinition(), execute }),
    ]);

    const result = await registry.run("drop_database", {}, context());

    expect(result).toMatchObject({ ok: false, error: "invalid_input" });
    expect(registry.has("drop_database")).toBe(false);
    expect(registry.has("__proto__")).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing argument", {}],
    ["an out-of-range argument", { value: 99 }],
    ["an unknown argument", { value: 2, url: "https://evil.example" }],
    ["a wrongly typed argument", { value: "2" }],
    ["a non-object payload", "value=2"],
  ])("rejects %s before running", async (_label, input) => {
    const execute = vi.fn(() => Promise.resolve({ doubled: 1 }));
    const registry = new AgentToolRegistry([
      defineAgentTool({ ...echoDefinition(), execute }),
    ]);

    await expect(registry.run("echo", input, context())).resolves.toMatchObject(
      { ok: false, error: "invalid_input" },
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("turns a throwing tool into a generic failure without leaking details", async () => {
    const registry = new AgentToolRegistry([
      defineAgentTool({
        ...echoDefinition(),
        execute: () => Promise.reject(new Error("secret db password")),
      }),
    ]);

    const result = await registry.run("echo", { value: 1 }, context());

    expect(result).toMatchObject({ ok: false, error: "failed" });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("rejects output that does not match the output schema", async () => {
    const registry = new AgentToolRegistry([
      defineAgentTool({
        ...echoDefinition(),
        execute: () =>
          Promise.resolve({ doubled: "many" as unknown as number }),
      }),
    ]);

    await expect(
      registry.run("echo", { value: 1 }, context()),
    ).resolves.toMatchObject({ ok: false, error: "failed" });
  });

  it("describes tools with a JSON schema for the planner", () => {
    const [descriptor] = new AgentToolRegistry([echo]).describe();

    expect(descriptor).toMatchObject({
      name: "echo",
      description: "Echoes a number.",
      inputSchema: {
        type: "object",
        properties: { value: { type: "integer" } },
        additionalProperties: false,
      },
    });
  });
});

describe("createAgentToolRegistry", () => {
  // The factory only stores the dependencies; no use case is invoked here.
  const registry = createAgentToolRegistry({} as AgentToolDependencies);

  it("exposes exactly the allowlist", () => {
    expect(registry.names.sort()).toEqual(
      [
        agentToolNames.getPlaceDetails,
        agentToolNames.getTripContext,
        agentToolNames.searchPlaces,
        agentToolNames.searchTopic,
        agentToolNames.searchTripKnowledge,
        agentToolNames.calculateDaySchedule,
        agentToolNames.evaluateItinerary,
        agentToolNames.getRoute,
        agentToolNames.searchAlternatives,
        agentToolNames.proposeChanges,
        agentToolNames.applyChanges,
      ].sort(),
    );
  });

  it("only allows the write tool to confirm a proposal, never to describe a change", () => {
    const apply = registry
      .describe()
      .find((tool) => tool.name === agentToolNames.applyChanges);

    expect(apply?.inputSchema).toMatchObject({
      properties: { confirm: { const: true } },
      additionalProperties: false,
    });
    expect(JSON.stringify(apply?.inputSchema)).not.toMatch(/placeId|name/);
  });

  it("does not let a tool take a trip id, coordinates or URLs from the model", () => {
    const schemas = Object.fromEntries(
      registry
        .describe()
        .map((tool) => [tool.name, JSON.stringify(tool.inputSchema)]),
    );

    for (const schema of Object.values(schemas)) {
      expect(schema).not.toMatch(/tripId|latitude|longitude|"lat"|"lon"|url/i);
    }
  });

  it("validates arguments of the real tools before touching any use case", async () => {
    const ctx = context();

    for (const [tool, input] of [
      [agentToolNames.searchPlaces, { categories: ["other"] }],
      [agentToolNames.searchPlaces, { limit: 50 }],
      [agentToolNames.getPlaceDetails, { placeId: "not-a-uuid" }],
      [agentToolNames.getTripContext, { fields: ["everything"] }],
      [agentToolNames.getTripContext, { tripId: "another-trip" }],
    ] as const) {
      await expect(registry.run(tool, input, ctx)).resolves.toMatchObject({
        ok: false,
        error: "invalid_input",
      });
    }
  });
});

function echoDefinition() {
  return {
    name: "echo",
    description: "Echoes a number.",
    inputSchema: z.strictObject({ value: z.number().int().min(1).max(9) }),
    outputSchema: z.object({ doubled: z.number() }),
    execute: (input: { value: number }) =>
      Promise.resolve({ doubled: input.value * 2 }),
    summarize: (output: { doubled: number }) => `Doble: ${output.doubled}`,
  };
}
