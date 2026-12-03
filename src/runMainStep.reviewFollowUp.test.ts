import { describe, expect, it } from "@jest/globals";

import {
  makeCore,
  makeFetch,
  makeMainDependencies,
} from "./actionDependencies.test-setup.js";
import { runMainStep } from "./runMainStep.js";

const followUpAnswer = {
  branch: "qawolf/fix/fix_8c2k4w",
  fixUrl: "https://app.qawolf.com/howl/bugs/all?id=cl9",
  prompt: "Address the review.",
  pullRequestNumber: 88,
  token: "qawolf_fix_secret",
};

async function runFollowUp() {
  const core = makeCore({
    agent: "claude-code",
    fix: "fix_8c2k4w",
    "qawolf-base-url": "https://qawolf.example/",
  });
  const deps = makeMainDependencies({
    core,
    fetch: makeFetch(Response.json(followUpAnswer)),
  });
  await runMainStep(deps);
  return { core, deps };
}

describe("runMainStep for a review of the fix's pull request", () => {
  it("makes no new branch, so the workflow can check out the pull request's branch", async () => {
    const { core, deps } = await runFollowUp();

    expect(deps.runGit).not.toHaveBeenCalledWith(
      expect.arrayContaining(["switch"]),
    );
    expect(deps.runGit).toHaveBeenCalledWith([
      "config",
      "user.name",
      "github-actions[bot]",
    ]);
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("tells the workflow which pull request to continue and where the reviews go", async () => {
    const { core } = await runFollowUp();

    expect(core.setOutput).toHaveBeenCalledWith("pull-request", "88");
    expect(core.setOutput).toHaveBeenCalledWith("agent", "claude-code");
    expect(Object.fromEntries(core.exportVariable.mock.calls)).toMatchObject({
      QAWOLF_BRANCH: "qawolf/fix/fix_8c2k4w",
      QAWOLF_REVIEW_FILE:
        "/home/runner/work/_temp/qawolf-fix_8c2k4w-reviews.json",
    });
  });

  it("names no pull request for a first fix", async () => {
    const core = makeCore({
      agent: "claude-code",
      fix: "fix_8c2k4w",
      "qawolf-base-url": "https://qawolf.example/",
    });
    const deps = makeMainDependencies({
      core,
      fetch: makeFetch(
        Response.json({ ...followUpAnswer, pullRequestNumber: undefined }),
      ),
    });

    await runMainStep(deps);

    expect(core.setOutput).toHaveBeenCalledWith("pull-request", "");
    expect(deps.runGit).toHaveBeenCalledWith([
      "switch",
      "-c",
      "qawolf/fix/fix_8c2k4w",
    ]);
  });
});
