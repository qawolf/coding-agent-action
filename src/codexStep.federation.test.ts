import { describe, expect, it } from "@jest/globals";
import { access } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

import { openAiRefusal } from "./agentStepStubs.test-setup.js";
import {
  type AgentStepRun,
  identityTokenNumber,
  promptText,
  requestToken,
  runAgentStep,
} from "./claudeCodeStep.test-setup.js";

const federation = {
  CODEX_API_KEY: "",
  OPENAI_IDENTITY_PROVIDER_ID: "idp_provider",
  OPENAI_SERVICE_ACCOUNT_ID: "svcacct_account",
  OPENAI_WIF_AUDIENCE: "https://api.openai.com/v1",
  STORED_KEY_IS_SET: "false",
};

async function runCodexStep(
  environment: Record<string, string>,
  inspect: (run: AgentStepRun) => Promise<void> | void,
): Promise<void> {
  await runAgentStep({ environment, inspect, step: "Codex" });
}

function accessDirectory(run: AgentStepRun): string {
  return `${run.runnerTemp}/qawolf-openai-access`;
}

describe("the Codex step with OpenAI federation", () => {
  it("trades GitHub's identity token for an OpenAI access token", async () => {
    await runCodexStep(federation, async (run) => {
      expect(run.exitCode).toBe(0);
      expect(run.agentPrompt).toBe(promptText);
      expect(run.curlCalls[0]).toContain(
        `Authorization: Bearer ${requestToken}`,
      );
      expect(run.curlCalls[0]).toContain(
        "audience=https%3A%2F%2Fapi.openai.com%2Fv1",
      );
      expect(run.curlCalls[1]).toContain("https://auth.openai.com/oauth/token");
      expect(
        JSON.parse((await run.readStubFile("exchange-request-2")) ?? ""),
      ).toEqual({
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        identity_provider_id: "idp_provider",
        service_account_id: "svcacct_account",
        subject_token: identityTokenNumber(1),
        subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      });
    });
  });

  it("makes Codex read the access token from a file each time it signs in", async () => {
    await runCodexStep(federation, async (run) => {
      const codexArguments = await run.readStubFile("agent-arguments");

      expect(codexArguments).toContain("model_provider=openai_federation");
      expect(codexArguments).toContain(
        'model_providers.openai_federation.base_url="https://api.openai.com/v1"',
      );
      expect(codexArguments).toContain(
        'model_providers.openai_federation.auth.command="cat"',
      );
      expect(codexArguments).toContain(
        `model_providers.openai_federation.auth.args=["${accessDirectory(run)}/token"]`,
      );
      expect(await run.readStubFile("first-access-token")).toBe(
        "access-token-2",
      );
    });
  });

  it("writes a new access token while the agent runs, because each one expires with GitHub's identity token", async () => {
    await runCodexStep(federation, async (run) => {
      const laterAccessToken = await run.readStubFile("later-access-token");

      expect(laterAccessToken).toMatch(/^access-token-\d+$/);
      expect(laterAccessToken).not.toBe("access-token-2");
    });
  });

  it("keeps the token that asks GitHub for identity tokens out of the agent's environment", async () => {
    await runCodexStep(federation, (run) => {
      expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_TOKEN")).toBe(
        false,
      );
      expect(run.agentEnvironment.has("ACTIONS_ID_TOKEN_REQUEST_URL")).toBe(
        false,
      );
    });
  });

  it("stops the exchanges and removes the access token when the agent exits", async () => {
    await runCodexStep(federation, async (run) => {
      const callsAtExit = await run.countCurlCalls();
      await wait(400);

      expect(await run.countCurlCalls()).toBe(callsAtExit);
      await expect(access(accessDirectory(run))).rejects.toThrow();
    });
  });

  it("keeps a stored key away from Codex and warns that the key is not used", async () => {
    await runCodexStep({ ...federation, STORED_KEY_IS_SET: "true" }, (run) => {
      expect(run.exitCode).toBe(0);
      expect(run.agentEnvironment.has("CODEX_API_KEY")).toBe(false);
      expect(run.output).toContain("::warning::");
      expect(run.output).toContain("OPENAI_API_KEY is not used");
    });
  });

  it.each(["OPENAI_SERVICE_ACCOUNT_ID", "OPENAI_WIF_AUDIENCE"])(
    "fails before the agent runs when the variable %s is missing",
    async (name) => {
      await runCodexStep({ ...federation, [name]: "" }, (run) => {
        expect(run.exitCode).toBe(1);
        expect(run.agentPrompt).toBeUndefined();
        expect(run.curlCalls).toEqual([]);
        expect(run.output).toContain("::error::");
        expect(run.output).toContain(`${name} is not set`);
      });
    },
  );

  it("fails before the agent runs when GitHub gives no identity token", async () => {
    await runCodexStep(
      { ...federation, GITHUB_REFUSES_IDENTITY_TOKEN: "true" },
      (run) => {
        expect(run.exitCode).toBe(1);
        expect(run.agentPrompt).toBeUndefined();
        expect(run.output).toContain("::error::");
        expect(run.output).toContain("id-token: write");
      },
    );
  });

  it("fails with OpenAI's answer, and does not use the stored key, when OpenAI refuses the exchange", async () => {
    await runCodexStep(
      {
        ...federation,
        OPENAI_REFUSES_EXCHANGE: "true",
        STORED_KEY_IS_SET: "true",
      },
      async (run) => {
        expect(run.exitCode).toBe(1);
        expect(run.agentPrompt).toBeUndefined();
        expect(run.output).toContain("::error::");
        expect(run.output).toContain(openAiRefusal);
        await expect(access(accessDirectory(run))).rejects.toThrow();
      },
    );
  });

  it("ends with the agent's exit code", async () => {
    await runCodexStep({ ...federation, AGENT_EXIT_CODE: "7" }, (run) => {
      expect(run.exitCode).toBe(7);
    });
  });
});

describe("the Codex step with a stored key", () => {
  it("asks for no token and adds no model provider", async () => {
    await runCodexStep(
      {
        CODEX_API_KEY: "stored-key",
        OPENAI_IDENTITY_PROVIDER_ID: "",
        OPENAI_SERVICE_ACCOUNT_ID: "",
        OPENAI_WIF_AUDIENCE: "",
        STORED_KEY_IS_SET: "true",
      },
      async (run) => {
        expect(run.exitCode).toBe(0);
        expect(run.agentEnvironment.get("CODEX_API_KEY")).toBe("stored-key");
        expect(run.curlCalls).toEqual([]);
        expect(await run.readStubFile("agent-arguments")).not.toContain(
          "model_provider",
        );
        expect(run.output).not.toContain("::warning::");
      },
    );
  });
});
