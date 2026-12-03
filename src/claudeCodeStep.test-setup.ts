import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const templatePath = join(
  import.meta.dirname,
  "../workflow/qawolf-coding-agent.yml",
);
const scriptStart = "        run: |";
const scriptIndent = "          ";

import {
  agentStub,
  curlStub,
  promptText,
  requestToken,
  requestUrl,
  sleepStub,
} from "./agentStepStubs.test-setup.js";

export {
  identitySubject,
  identityTokenNumber,
  promptText,
  requestToken,
  requestUrl,
} from "./agentStepStubs.test-setup.js";

export type AgentStep = "Claude Code" | "Codex" | "Cursor";

async function readAgentStepScript(step: AgentStep): Promise<string> {
  const lines = (await readFile(templatePath, "utf8")).split("\n");
  const stepIndex = lines.indexOf(`      - name: ${step}`);
  const scriptIndex = lines.indexOf(scriptStart, stepIndex);
  if (stepIndex === -1 || scriptIndex === -1)
    throw Error(`The template has no ${step} step with a script`);
  const afterScript = lines.slice(scriptIndex + 1);
  const endIndex = afterScript.findIndex(
    (line) => line !== "" && !line.startsWith(scriptIndent),
  );
  return afterScript
    .slice(0, endIndex === -1 ? afterScript.length : endIndex)
    .map((line) => line.slice(scriptIndent.length))
    .join("\n");
}

async function readOptionalFile(path: string): Promise<string | undefined> {
  return await readFile(path, "utf8").catch(() => undefined);
}

function parseEnvironment(text: string | undefined): Map<string, string> {
  return new Map(
    (text ?? "")
      .split("\n")
      .filter((line) => line.includes("="))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function runScript(options: {
  environment: Record<string, string>;
  scriptPath: string;
}): Promise<{ exitCode: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-e", options.scriptPath], {
      env: options.environment,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: string[] = [];
    child.stdout.on("data", (chunk) => chunks.push(String(chunk)));
    child.stderr.on("data", (chunk) => chunks.push(String(chunk)));
    child.on("error", reject);
    child.on("close", (exitCode) =>
      resolve({ exitCode, output: chunks.join("") }),
    );
  });
}

export type AgentStepRun = {
  agentEnvironment: Map<string, string>;
  agentPrompt: string | undefined;
  countCurlCalls: () => Promise<number>;
  curlCalls: string[];
  exitCode: number | null;
  firstIdentityToken: string | undefined;
  identityDirectory: string;
  laterIdentityToken: string | undefined;
  output: string;
  readStubFile: (name: string) => Promise<string | undefined>;
  runnerTemp: string;
};

export async function runClaudeCodeStep(
  environment: Record<string, string>,
  inspect: (run: AgentStepRun) => Promise<void> | void,
): Promise<void> {
  await runAgentStep({ environment, inspect, step: "Claude Code" });
}

export async function runAgentStep({
  environment,
  inspect,
  step,
}: {
  environment: Record<string, string>;
  inspect: (run: AgentStepRun) => Promise<void> | void;
  step: AgentStep;
}): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "agent-step-"));
  const cursorBinDirectory = join(directory, ".local", "bin");
  const binDirectory = join(directory, "bin");
  const runnerTemp = join(directory, "runner-temp");
  const scriptPath = join(directory, "step.sh");
  const promptFile = join(directory, "prompt.md");
  const stubs = [
    { content: curlStub, path: join(binDirectory, "curl") },
    { content: agentStub, path: join(binDirectory, "npx") },
    { content: sleepStub, path: join(binDirectory, "sleep") },
    { content: agentStub, path: join(cursorBinDirectory, "agent") },
  ];
  try {
    await mkdir(binDirectory);
    await mkdir(cursorBinDirectory, { recursive: true });
    await mkdir(runnerTemp);
    await Promise.all(
      stubs.map(async ({ content, path }) => {
        await writeFile(path, content);
        await chmod(path, 0o755);
      }),
    );
    await writeFile(scriptPath, await readAgentStepScript(step));
    await writeFile(promptFile, promptText);
    const { exitCode, output } = await runScript({
      environment: {
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: requestToken,
        ACTIONS_ID_TOKEN_REQUEST_URL: requestUrl,
        HOME: directory,
        PATH: `${binDirectory}:${process.env["PATH"] ?? ""}`,
        QAWOLF_PROMPT_FILE: promptFile,
        RUNNER_TEMP: runnerTemp,
        STUB_DIR: directory,
        ...environment,
      },
      scriptPath,
    });
    const readCurlCalls = async () =>
      ((await readOptionalFile(join(directory, "curl-calls"))) ?? "")
        .split("\n")
        .filter((line) => line !== "");
    await inspect({
      agentEnvironment: parseEnvironment(
        await readOptionalFile(join(directory, "agent-environment")),
      ),
      agentPrompt: await readOptionalFile(join(directory, "agent-prompt")),
      countCurlCalls: async () => (await readCurlCalls()).length,
      curlCalls: await readCurlCalls(),
      exitCode,
      firstIdentityToken: await readOptionalFile(
        join(directory, "first-identity-token"),
      ),
      identityDirectory: join(runnerTemp, "qawolf-anthropic-identity"),
      laterIdentityToken: await readOptionalFile(
        join(directory, "later-identity-token"),
      ),
      output,
      readStubFile: (name) => readOptionalFile(join(directory, name)),
      runnerTemp,
    });
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}
