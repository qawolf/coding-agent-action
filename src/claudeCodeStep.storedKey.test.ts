import { describe, expect, it } from "@jest/globals";

import { promptText, runClaudeCodeStep } from "./claudeCodeStep.test-setup.js";

const storedKey = {
  ANTHROPIC_API_KEY: "sk-ant-stored",
  ANTHROPIC_FEDERATION_RULE_ID: "",
  ANTHROPIC_ORGANIZATION_ID: "",
  ANTHROPIC_SERVICE_ACCOUNT_ID: "",
  ANTHROPIC_WORKSPACE_ID: "",
  CLAUDE_CODE_OAUTH_TOKEN: "",
  STORED_KEY_IS_SET: "true",
};

const federationVariables = [
  "ANTHROPIC_FEDERATION_RULE_ID",
  "ANTHROPIC_IDENTITY_TOKEN_FILE",
  "ANTHROPIC_ORGANIZATION_ID",
  "ANTHROPIC_SERVICE_ACCOUNT_ID",
  "ANTHROPIC_WORKSPACE_ID",
];

describe("the Claude Code step with a stored key", () => {
  it("runs Claude Code with the key and no federation", async () => {
    await runClaudeCodeStep(storedKey, (run) => {
      expect(run.exitCode).toBe(0);
      expect(run.agentPrompt).toBe(promptText);
      expect(run.agentEnvironment.get("ANTHROPIC_API_KEY")).toBe(
        "sk-ant-stored",
      );
      expect(
        federationVariables.filter((name) => run.agentEnvironment.has(name)),
      ).toEqual([]);
      expect(run.curlCalls).toEqual([]);
      expect(run.output).not.toContain("::warning::");
    });
  });

  it("runs Claude Code with the OAuth token alone", async () => {
    await runClaudeCodeStep(
      {
        ...storedKey,
        ANTHROPIC_API_KEY: "",
        CLAUDE_CODE_OAUTH_TOKEN: "stored-oauth-token",
      },
      (run) => {
        expect(run.agentEnvironment.get("CLAUDE_CODE_OAUTH_TOKEN")).toBe(
          "stored-oauth-token",
        );
        expect(run.agentEnvironment.has("ANTHROPIC_API_KEY")).toBe(false);
      },
    );
  });
});

describe.each([
  ["a stored key", storedKey],
  [
    "federation",
    {
      ...storedKey,
      ANTHROPIC_API_KEY: "",
      ANTHROPIC_FEDERATION_RULE_ID: "fdrl_rule",
      ANTHROPIC_ORGANIZATION_ID: "11111111-2222-3333-4444-555555555555",
      STORED_KEY_IS_SET: "false",
    },
  ],
])("the Claude Code step with %s", (_name, environment) => {
  it("keeps the token that asks GitHub for identity tokens out of the agent's environment", async () => {
    await runClaudeCodeStep(environment, (run) => {
      expect(run.agentPrompt).toBe(promptText);
      expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_TOKEN")).toBe(
        false,
      );
      expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_URL")).toBe(
        false,
      );
    });
  });
});
