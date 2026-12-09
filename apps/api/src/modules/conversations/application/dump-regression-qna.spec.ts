import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "vitest";
import {
  questionPreludes,
  regressionQuestions,
  setupKyoto,
} from "./agent-regression.testing.js";

/**
 * One-shot dump of the 20 offline Q&A for human review after capability cuts.
 * Not an assertion suite: always writes `.tools/probe-qna-20.mock-after-p2b.txt`.
 */
describe("dump regression Q&A (offline mock)", () => {
  it(
    "writes every question with its reply",
    async () => {
      const lines: string[] = [
        "# Sonda offline mock — fixture Kioto (post P1/P1b/P2/P2b)",
        `# Generado: ${new Date().toISOString()}`,
        "",
      ];

      for (const question of regressionQuestions) {
        const harness = setupKyoto();
        const prelude = questionPreludes[question.n];
        if (prelude !== undefined) {
          await harness.useCase.execute(harness.trip.id, { text: prelude });
        }
        const result = await harness.useCase.executeWithDiagnostics(
          harness.trip.id,
          { text: question.text },
        );
        const tools = result.trace.toolCalls.map((call) => call.tool).join(", ");
        lines.push(`---`);
        lines.push(`Q${question.n} · ${question.section}`);
        lines.push(`PREGUNTA: ${question.text}`);
        lines.push(
          `META: intent=${result.response.intent} route=${result.trace.route} tools=[${tools}] sources=${result.response.sources.length}`,
        );
        lines.push(`RESPUESTA: ${result.response.reply}`);
        lines.push("");
      }

      const out = resolve(
        process.cwd(),
        "../../.tools/probe-qna-20.mock-after-p2b.txt",
      );
      writeFileSync(out, lines.join("\n"), "utf8");
      // eslint-disable-next-line no-console
      console.log(`Wrote ${out}`);
    },
    120_000,
  );
});
