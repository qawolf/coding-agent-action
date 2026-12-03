import { describe, expect, it } from "@jest/globals";
import { access } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

import {
  identitySubject,
  identityTokenNumber,
  promptText,
  requestToken,
  runClaudeCodeStep,
} from "./claudeCodeStep.test-setup.js";

const federation = {
  ANTHROPIC_API_KEY: "",
  ANTHROPIC_FEDERATION_RULE_ID: "fdrl_rule",
  ANTHROPIC_ORGANIZATION_ID: "11111111-2222-3333-4444-555555555555",
  ANTHROPIC_SERVICE_ACCOUNT_ID: "",
  ANTHROPIC_WORKSPACE_ID: "",
  CLAUDE_CODE_OAUTH_TOKEN: "",
  STORED_KEY_IS_SET: "false",
};

describe("the Claude Code step with Anthropic federation", () => {
  it("gives Claude Code GitHub's identity token for Anthropic in a file", async () => {
    await runClaudeCodeStep(federation, (run) => {
      expect(run.exitCode).toBe(0);
      expect(run.agentPrompt).toBe(promptText);
      expect(run.curlCalls[0]).toContain(
        `Authorization: Bearer ${requestToken}`,
      );
      expect(run.curlCalls[0]).toContain(
        "audience=https%3A%2F%2Fapi.anthropic.com",
      );
      expect(run.firstIdentityToken).toBe(identityTokenNumber(1));
      expect(run.agentEnvironment.get("ANTHROPIC_IDENTITY_TOKEN_FILE")).toBe(
        `${run.identityDirectory}/token`,
      );
      expect(run.agentEnvironment.get("ANTHROPIC_FEDERATION_RULE_ID")).toBe(
        "fdrl_rule",
      );
      expect(run.agentEnvironment.get("ANTHROPIC_ORGANIZATION_ID")).toBe(
        federation.ANTHROPIC_ORGANIZATION_ID,
      );
    });
  });

  it("writes a new identity token while the agent runs, because Anthropic takes each one once", async () => {
    await runClaudeCodeStep(federation, (run) => {
      expect(run.laterIdentityToken).toMatch(/\.signature-\d+$/);
      expect(run.laterIdentityToken).not.toBe(run.firstIdentityToken);
    });
  });

  it("prints the subject that the federation rule must match, which differs by repository", async () => {
    await runClaudeCodeStep(federation, (run) => {
      expect(run.output).toContain(
        `GitHub's subject for this run: ${identitySubject}.`,
      );
    });
  });

  it("stops writing identity tokens and removes them when the agent exits", async () => {
    await runClaudeCodeStep(federation, async (run) => {
      const callsAtExit = await run.countCurlCalls();
      await wait(400);

      expect(await run.countCurlCalls()).toBe(callsAtExit);
      await expect(access(run.identityDirectory)).rejects.toThrow();
    });
  });

  it("keeps a stored key away from Claude Code, which would use the key and not federation", async () => {
    const withStoredKey = {
      ...federation,
      ANTHROPIC_API_KEY: "sk-ant-stored",
      CLAUDE_CODE_OAUTH_TOKEN: "stored-oauth-token",
      STORED_KEY_IS_SET: "true",
    };

    await runClaudeCodeStep(withStoredKey, (run) => {
      expect(run.exitCode).toBe(0);
      expect(run.agentEnvironment.has("ANTHROPIC_API_KEY")).toBe(false);
      expect(run.agentEnvironment.has("CLAUDE_CODE_OAUTH_TOKEN")).toBe(false);
      expect(run.output).toContain("::warning::");
      expect(run.output).toContain("ANTHROPIC_API_KEY");
    });
  });

  it("passes the service account and the workspace only when they are set", async () => {
    await runClaudeCodeStep(federation, (run) => {
      expect(run.agentEnvironment.has("ANTHROPIC_SERVICE_ACCOUNT_ID")).toBe(
        false,
      );
      expect(run.agentEnvironment.has("ANTHROPIC_WORKSPACE_ID")).toBe(false);
    });
    await runClaudeCodeStep(
      {
        ...federation,
        ANTHROPIC_SERVICE_ACCOUNT_ID: "svac_account",
        ANTHROPIC_WORKSPACE_ID: "wrkspc_workspace",
      },
      (run) => {
        expect(run.agentEnvironment.get("ANTHROPIC_SERVICE_ACCOUNT_ID")).toBe(
          "svac_account",
        );
        expect(run.agentEnvironment.get("ANTHROPIC_WORKSPACE_ID")).toBe(
          "wrkspc_workspace",
        );
      },
    );
  });

  it("fails before the agent runs when the organization variable is missing", async () => {
    await runClaudeCodeStep(
      { ...federation, ANTHROPIC_ORGANIZATION_ID: "" },
      (run) => {
        expect(run.exitCode).toBe(1);
        expect(run.agentPrompt).toBeUndefined();
        expect(run.output).toContain("::error::");
        expect(run.output).toContain("ANTHROPIC_ORGANIZATION_ID is not set");
      },
    );
  });

  it("fails before the agent runs when GitHub gives no identity token", async () => {
    await runClaudeCodeStep(
      { ...federation, GITHUB_REFUSES_IDENTITY_TOKEN: "true" },
      (run) => {
        expect(run.exitCode).toBe(1);
        expect(run.agentPrompt).toBeUndefined();
        expect(run.output).toContain("id-token: write");
      },
    );
  });

  it("ends with the agent's exit code", async () => {
    await runClaudeCodeStep({ ...federation, AGENT_EXIT_CODE: "7" }, (run) => {
      expect(run.exitCode).toBe(7);
    });
  });
});
