import { execFile } from "node:child_process";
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
import { promisify } from "node:util";

const runFile = promisify(execFile);

const templatePath = join(
  import.meta.dirname,
  "../workflow/qawolf-coding-agent.yml",
);

export async function readTemplate(): Promise<string> {
  return await readFile(templatePath, "utf8");
}

export function runScriptOfStep(options: {
  stepName: string;
  template: string;
}): string {
  const lines = options.template.split("\n");
  const stepStart = lines.indexOf(`      - name: ${options.stepName}`);
  if (stepStart === -1) throw Error(`No step named ${options.stepName}`);
  const runStart = lines.indexOf("        run: |", stepStart);
  if (runStart === -1) throw Error(`${options.stepName} has no run script`);
  const scriptIndent = "          ";
  const afterRun = lines.slice(runStart + 1);
  const scriptEnd = afterRun.findIndex(
    (line) => line !== "" && !line.startsWith(scriptIndent),
  );
  return afterRun
    .slice(0, scriptEnd === -1 ? afterRun.length : scriptEnd)
    .map((line) => line.slice(scriptIndent.length))
    .join("\n");
}

const fakeGh = `#!/bin/bash
case "$*" in
  "api repos/howlhotel/web/pulls/88 --jq .base.ref") echo main ;;
  "api --paginate --slurp repos/howlhotel/web/pulls/88/reviews") cat "$FIXTURES/reviews.json" ;;
  "api --paginate --slurp repos/howlhotel/web/pulls/88/comments") cat "$FIXTURES/comments.json" ;;
  "api repos/howlhotel/web/collaborators/"*"/permission --jq .permission")
    login="\${2#repos/howlhotel/web/collaborators/}"
    answer="$(cat "$FIXTURES/permission-\${login%/permission}")"
    case "$answer" in
      HTTP*) echo "gh: refused ($answer)" >&2; exit 1 ;;
      *) echo "$answer" ;;
    esac ;;
  *) echo "unexpected gh call: $*" >&2; exit 1 ;;
esac
`;

const seedRepository = `set -euo pipefail
git init --quiet --initial-branch=main seed
cd seed
git config user.name test && git config user.email test@example.com
commit() { git commit --quiet --allow-empty -m "$1"; }
commit first
git switch --quiet -c qawolf/fix/fix_8c2k4w
echo fixed > todos.ts && git add todos.ts && commit "Fix the todos"
git switch --quiet main
for number in $(seq 1 60); do commit "later $number"; done
git clone --quiet --bare . ../origin.git
cd ..
git clone --quiet --depth 1 "file://$PWD/origin.git" checkout
`;

export const fixBranch = "qawolf/fix/fix_8c2k4w";

export type StepRun = {
  changedFiles: string[];
  exit: "failed" | "succeeded";
  githubEnv: string;
  output: string;
  reviewFile: unknown;
};

async function readOptionalFile(path: string): Promise<string> {
  return await readFile(path, "utf8").catch(() => "");
}

export async function runContinueStep(options: {
  comments: unknown[];
  permissionOfLogin: Record<string, string>;
  reviews: unknown[];
  script: string;
}): Promise<StepRun> {
  const directory = await mkdtemp(join(tmpdir(), "coding-agent-workflow-"));
  const fixtures = join(directory, "fixtures");
  const tools = join(directory, "bin");
  const checkout = join(directory, "checkout");
  const gitEnvironment = {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_KEY_0: `url.file://${join(directory, "origin.git")}.insteadOf`,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_VALUE_0:
      "https://x-access-token:ghs_run_token@github.com/howlhotel/web",
    PATH: `${tools}:${process.env.PATH ?? ""}`,
  };
  try {
    await mkdir(fixtures);
    await mkdir(tools);
    await writeFile(join(tools, "gh"), fakeGh);
    await chmod(join(tools, "gh"), 0o755);
    await writeFile(
      join(fixtures, "reviews.json"),
      JSON.stringify([options.reviews]),
    );
    await writeFile(
      join(fixtures, "comments.json"),
      JSON.stringify([options.comments]),
    );
    await Promise.all(
      Object.entries(options.permissionOfLogin).map(([login, permission]) =>
        writeFile(join(fixtures, `permission-${login}`), `${permission}\n`),
      ),
    );
    await runFile("bash", ["-c", seedRepository], {
      cwd: directory,
      env: gitEnvironment,
    });
    const reviewFilePath = join(directory, "reviews-for-agent.json");
    const githubEnvPath = join(directory, "github-env");
    const ran = await runFile(
      "bash",
      ["-eo", "pipefail", "-c", options.script],
      {
        cwd: checkout,
        env: {
          ...gitEnvironment,
          FIXTURES: fixtures,
          GH_TOKEN: "ghs_run_token",
          GITHUB_ENV: githubEnvPath,
          GITHUB_REPOSITORY: "howlhotel/web",
          PULL_REQUEST: "88",
          QAWOLF_BRANCH: fixBranch,
          QAWOLF_REVIEW_FILE: reviewFilePath,
          RUNNER_TEMP: directory,
        },
      },
    ).then(
      (result) => ({ exit: "succeeded" as const, output: result.stdout }),
      (error: unknown) => ({ exit: "failed" as const, output: String(error) }),
    );
    const changed = await runFile(
      "git",
      ["diff", "--name-only", "refs/remotes/qawolf/base...HEAD"],
      { cwd: checkout, env: gitEnvironment },
    ).then(
      (result) => result.stdout.trim().split("\n"),
      () => [],
    );
    const reviewFileText = await readOptionalFile(reviewFilePath);
    const reviewFile: unknown = reviewFileText
      ? JSON.parse(reviewFileText)
      : "not-written";
    return {
      ...ran,
      changedFiles: changed,
      githubEnv: await readOptionalFile(githubEnvPath),
      reviewFile,
    };
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}
