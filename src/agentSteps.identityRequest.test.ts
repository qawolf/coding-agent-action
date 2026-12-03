import { describe, expect, it } from "@jest/globals";

import { runAgentStep } from "./claudeCodeStep.test-setup.js";

describe.each([
  { key: "CODEX_API_KEY", step: "Codex" as const },
  { key: "CURSOR_API_KEY", step: "Cursor" as const },
])("the $step step", ({ key, step }) => {
  it("keeps the token that asks GitHub for identity tokens out of the agent's environment", async () => {
    await runAgentStep({
      environment: { [key]: "stored-key" },
      inspect(run) {
        expect(run.exitCode).toBe(0);
        expect(run.agentEnvironment.get(key)).toBe("stored-key");
        expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_TOKEN")).toBe(
          false,
        );
        expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_URL")).toBe(
          false,
        );
      },
      step,
    });
  });

  it("ends with the agent's exit code", async () => {
    await runAgentStep({
      environment: { AGENT_EXIT_CODE: "7", [key]: "stored-key" },
      inspect(run) {
        expect(run.exitCode).toBe(7);
      },
      step,
    });
  });
});
