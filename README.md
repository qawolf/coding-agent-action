# QA Wolf coding agent

## Introduction

This action hands a bug that QA Wolf found to your own coding agent, in your own CI. Your agent fixes the bug with your keys and your checks. QA Wolf then opens a pull request from the fix's branch and runs the bug's flows on its preview to confirm the fix.

QA Wolf starts the workflow when a loop's instructions use `/coding-agent`. You do not start it yourself.

The action gets no key or token of yours, and it needs no QA Wolf API key. It proves which repository it runs in with the run's GitHub OIDC token. Each agent's key goes only to that agent's step.

## Quick start

1. Copy [`workflow/qawolf-coding-agent.yml`](./workflow/qawolf-coding-agent.yml) to `.github/workflows/qawolf-coding-agent.yml` on your default branch. Keep the file name: QA Wolf starts the workflow by it.
2. Add one of these repository secrets. The first one that is set picks the agent.

| Agent       | Secret                                                                        |
| ----------- | ----------------------------------------------------------------------------- |
| Claude Code | `ANTHROPIC_API_KEY`, or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) |
| Codex       | `OPENAI_API_KEY`                                                              |
| Cursor      | `CURSOR_API_KEY`                                                              |

Claude Code can also sign in with no stored key. See [Claude Code with Anthropic federation](#claude-code-with-anthropic-federation).

Codex can also sign in with no stored key. See [Codex with OpenAI federation](#codex-with-openai-federation).

To use your own CLI, set `AGENT: command` in the file and fill in the "Your command" step.

When the file reaches your default branch, QA Wolf starts it once with the fix `check`. That run reports the agent the file picked, and no agent runs.

## Claude Code with Anthropic federation

With [Workload Identity Federation](https://platform.claude.com/docs/en/manage-claude/workload-identity-federation), the Claude Code step trades the run's GitHub identity token for an Anthropic access token that lives 10 minutes at most. The repository then stores no Anthropic key.

In the Claude Console, an admin of your Anthropic organization does these steps:

1. Open **Settings › Workload identity** and click **Connect workload**.
2. Select the **GitHub Actions** tile.
3. Fill in the fields of the wizard with the match values below. The wizard registers GitHub as an issuer, and creates a service account and a federation rule.
4. Note the rule's ID (`fdrl_...`) and the service account's ID (`svac_...`). Your organization's ID is on **Settings › Organization**.

Match only this workflow on your default branch. Replace `your-org`, `your-repo` and `main` with your own values:

| Field of the rule         | Value                                                                          |
| ------------------------- | ------------------------------------------------------------------------------ |
| `subject_prefix`          | The subject of the run. See below                                              |
| `audience`                | `https://api.anthropic.com`                                                    |
| `claims.repository_owner` | `your-org`                                                                     |
| `claims.event_name`       | `workflow_dispatch`                                                            |
| `claims.workflow_ref`     | `your-org/your-repo/.github/workflows/qawolf-coding-agent.yml@refs/heads/main` |

GitHub writes the subject of a run in one of two forms. The rule matches the subject exactly, so the other form fails with `Authentication failed`.

| Repository                                                                               | `subject_prefix`                                                         |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Created before July 15, 2026                                                             | `repo:your-org/your-repo:ref:refs/heads/main`                            |
| Created after that date, or renamed or transferred after it, or opted in to the new form | `repo:your-org@<owner ID>/your-repo@<repository ID>:ref:refs/heads/main` |

To get the two IDs, run `gh api repos/your-org/your-repo --jq '.owner.id, .id'`. If you are not sure which form applies, read the log of the Claude Code step. It prints "GitHub's subject for this run", which is the exact value for `subject_prefix`. An organization can also set its own subject template, and the log shows that too.

Then add these repository variables in **Settings › Secrets and variables › Actions › Variables**. They are not secrets.

| Variable                       | Value                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------- |
| `ANTHROPIC_FEDERATION_RULE_ID` | The rule's ID, `fdrl_...`. This variable turns federation on                     |
| `ANTHROPIC_ORGANIZATION_ID`    | Your organization's ID. Required with federation                                 |
| `ANTHROPIC_SERVICE_ACCOUNT_ID` | The service account's ID, `svac_...`. Optional                                   |
| `ANTHROPIC_WORKSPACE_ID`       | The workspace's ID, `wrkspc_...`. Set it when the rule covers several workspaces |

What the workflow does with federation:

- When `ANTHROPIC_FEDERATION_RULE_ID` is set, the agent is Claude Code and federation is used. The step gets no `ANTHROPIC_API_KEY` and no `CLAUDE_CODE_OAUTH_TOKEN`, because Claude Code uses a stored key before federation. If one of those secrets is also set, the run shows a warning that names them.
- When `ANTHROPIC_ORGANIZATION_ID` is not set, the step fails before the agent runs and names the variable.
- The step asks GitHub for an identity token with the audience `https://api.anthropic.com` and writes it to a file under `$RUNNER_TEMP`. GitHub's token lives about 5 minutes and Anthropic accepts each token once. So the step writes a new token every minute while the agent runs, and Claude Code reads the file each time it signs in again.
- The step prints the subject of the run's identity token, so you can compare it with the rule.
- When the agent exits, the step stops the writes and deletes the file.

Anthropic federation is for Claude Code on GitHub Actions. Cursor and GitLab CI/CD use a stored key.

## Codex with OpenAI federation

With OpenAI's [workload identity federation](https://developers.openai.com/api/docs/guides/workload-identity-federation/github-actions), the Codex step trades the run's GitHub identity token for an OpenAI access token. The repository then stores no OpenAI key. OpenAI bills the use to the API project of the service account.

In the OpenAI Platform, an admin of your OpenAI organization does these steps:

1. Open **Organization Settings › Security › Workload Identity Provider** and create a provider.
2. Set **OIDC Issuer URL** to `https://token.actions.githubusercontent.com`.
3. Set **Audience** to one exact value, such as `https://api.openai.com/v1`.
4. Add a service account mapping to the provider, with the match values below.
5. Select the project and the service account that the workflow can use.
6. Note the provider's ID and the service account's ID.

Match only this workflow on your default branch. Add one key and value row for each line. Replace `your-org`, `your-repo` and `main` with your own values:

| Key            | Value                                                                          |
| -------------- | ------------------------------------------------------------------------------ |
| `repository`   | `your-org/your-repo`                                                           |
| `ref`          | `refs/heads/main`                                                              |
| `event_name`   | `workflow_dispatch`                                                            |
| `workflow_ref` | `your-org/your-repo/.github/workflows/qawolf-coding-agent.yml@refs/heads/main` |

Then add these repository variables in **Settings › Secrets and variables › Actions › Variables**. They are not secrets.

| Variable                      | Value                                                       |
| ----------------------------- | ----------------------------------------------------------- |
| `OPENAI_IDENTITY_PROVIDER_ID` | The provider's ID. This variable turns federation on        |
| `OPENAI_SERVICE_ACCOUNT_ID`   | The service account's ID. Required with federation          |
| `OPENAI_WIF_AUDIENCE`         | The provider's **Audience** value. Required with federation |

What the workflow does with federation:

- When `OPENAI_IDENTITY_PROVIDER_ID` is set, the Codex step uses federation and gets no `OPENAI_API_KEY`. If that secret is also set, the run shows a warning that names it. Claude Code is still the agent when an Anthropic key or `ANTHROPIC_FEDERATION_RULE_ID` is set.
- When `OPENAI_SERVICE_ACCOUNT_ID` or `OPENAI_WIF_AUDIENCE` is not set, the step fails before the agent runs and names the variable.
- The step asks GitHub for an identity token with the audience in `OPENAI_WIF_AUDIENCE`. It posts the token to `https://auth.openai.com/oauth/token` and writes OpenAI's access token to a file under `$RUNNER_TEMP`.
- If OpenAI refuses the token, the step fails before the agent runs and prints OpenAI's answer. The step never uses the stored key in its place.
- OpenAI's access token does not live longer than GitHub's identity token, which lives about 5 minutes. So the step gets a new access token every minute while the agent runs.
- The step gives Codex a model provider for `https://api.openai.com/v1` that reads the file again every minute. Codex does not use its built-in OpenAI provider in this mode.
- When the agent exits, the step stops the exchanges and deletes the file.

Codex has a second federation, for a ChatGPT workspace, with the variables `OPENAI_FEDERATION_RULE_ID` and `OPENAI_IDENTITY_TOKEN_FILE`. It is a beta that OpenAI turns on for one workspace at a time. The workflow file does not support it.

OpenAI federation is for Codex on GitHub Actions. GitLab CI/CD uses a stored key.

## What the action does

The action runs twice: as its own step before the agent's step, and as a post step when the job ends.

Its step:

1. Asks GitHub for an OIDC token with the audience `https://app.qawolf.com`. The workflow needs `id-token: write`.
2. Starts the fix at QA Wolf with that token and the agent's name. QA Wolf answers with the prompt, the branch name and a fix token.
3. Makes the fix's branch, such as `qawolf/fix/fix_8c2k4w`, from the checked-out commit. It sets the commit author to `github-actions[bot]`, so the agent can commit. For a [review of the fix's pull request](#a-review-of-the-fixs-pull-request), it makes no branch, because the workflow checks out the pull request's branch.
4. Writes the prompt to a file and exports the [environment variables](#environment-variables) for the next steps.

Its post step always runs. It reads the result file and reports it to QA Wolf. When there is no result file, it reports that the fix failed, so QA Wolf hears of every run that started.

The calls to QA Wolf retry `429` (after `Retry-After`) five times, with a backoff from 1 second to 1 minute. The reports of events also retry network errors and `5xx`. The start does not, because QA Wolf starts a fix only once and a lost answer may hide a start that worked. Its step then fails.

## Inputs

### `fix`

**Required**. The fix QA Wolf asked for. QA Wolf fills it in when it starts the workflow. The value `check` is a setup check: the action reports the agent and no agent runs.

### `agent`

**Required**. The agent the workflow picked: `claude-code`, `codex`, `cursor`, `command` or `none`. The reference workflow sets it in the `AGENT` line.

With `none`, the action reports to QA Wolf that the repository is not set up, and its step fails with the secrets or the variable to add.

### `qawolf-base-url`

The base URL of the QA Wolf API. Defaults to `https://app.qawolf.com`.

## Outputs

### `agent`

The agent whose step runs next, such as `claude-code`. Empty for a setup check and when there is no agent, so no agent step runs.

### `pull-request`

The number of the pull request to continue, when a reviewer submitted a review on the fix's pull request. Empty for a first fix. The workflow's "Continue the pull request" step runs only when it is set.

## Environment variables

The action exports these for the steps after it:

| Variable             | Value                                                                              |
| -------------------- | ---------------------------------------------------------------------------------- |
| `QAWOLF_PROMPT_FILE` | The file that holds the prompt for the agent                                       |
| `QAWOLF_RESULT_FILE` | The file the agent writes its result to                                            |
| `QAWOLF_BRANCH`      | The fix's branch, which the action checked out                                     |
| `QAWOLF_FIX_ID`      | The fix's id                                                                       |
| `QAWOLF_FIX_URL`     | The bug's page in QA Wolf                                                          |
| `QAWOLF_FIX_TOKEN`   | A token that can only read this fix and report its events. It is masked in the log |
| `QAWOLF_REVIEW_FILE` | The file the workflow writes the pull request's reviews to. Set only for a review  |

## The result file

The prompt tells the agent to write its result as JSON to `$QAWOLF_RESULT_FILE`:

```json
{
  "status": "fixed",
  "title": "A pull request title, under 72 characters",
  "summary": "What was wrong and what changed, in two or three sentences",
  "cause": "path/to/file.ts:42, and why it caused the bug",
  "checks": [{ "name": "npm run lint", "result": "passed", "note": "" }],
  "repository": "owner/name, only for no_fix when the cause is in another repository"
}
```

- `status` is `fixed`, `no_fix` or `failed`. Each check's `result` is `passed`, `failed` or `skipped`.
- A command that opened its own pull request adds `pullRequestUrl`.
- A command that started work somewhere else and exited writes `{"status":"working"}`. The post step then tells QA Wolf that the work goes on, and does not end the fix.
- A missing file, or a file that is not in this shape, ends the fix as `failed`.
- QA Wolf does not use a `previewUrl` in the result. It runs the bug's flows only on a deployment that your code host or your deploy job reports for the pull request, because the agent reads an untrusted bug report and the flows run with your environment's variables.

The "Push the fix" step of the workflow reads `status` and `title`. When the status is `fixed`, it commits what the agent left and pushes `$QAWOLF_BRANCH` with the run's own `GITHUB_TOKEN`.

## A review of the fix's pull request

When a person who can push to the repository submits a review on the fix's pull request, QA Wolf starts the workflow again with the input `pull_request`. The run addresses the review on the same branch, so the same pull request gets the new commit.

1. The workflow starts on your default branch, as for a first fix. QA Wolf checks the run's OIDC token the same way: the repository, the workflow file on the default branch, and the run that QA Wolf started.
2. The action's step gets a prompt for the review from QA Wolf, sets `QAWOLF_REVIEW_FILE`, and sets the output `pull-request`.
3. The "Continue the pull request" step checks out `$QAWOLF_BRANCH` with the run's own `GITHUB_TOKEN`. It fetches history until the branch and the pull request's base branch share a commit, and sets `QAWOLF_BASE_REF`, so the agent can run `git diff "$QAWOLF_BASE_REF"...HEAD`. It then reads the pull request's reviews and review comments with `gh api` and writes them as JSON to `$QAWOLF_REVIEW_FILE`. It keeps only what people with the `write` or `admin` permission wrote, and it drops bots. If GitHub does not answer for a reviewer's permission, the step fails, and no agent runs on a partial review file.
4. The agent's step reads the prompt and the review file, and commits its change. It gets no GitHub token.
5. The "Push the fix" step pushes the commit to the pull request's branch.

QA Wolf sends no review text. The review file comes from GitHub, inside your run.

The review file:

```json
{
  "reviews": [
    {
      "id": 501,
      "author": "maintainer",
      "state": "CHANGES_REQUESTED",
      "body": "Keep the notes when the title is empty too.",
      "submittedAt": "2026-11-20T10:00:00Z"
    }
  ],
  "comments": [
    {
      "id": 9001,
      "reviewId": 501,
      "inReplyToId": null,
      "author": "maintainer",
      "path": "src/todos.ts",
      "line": 12,
      "body": "This drops the notes for an empty title.",
      "diffHunk": "@@ -10,3 +10,4 @@"
    }
  ]
}
```

QA Wolf starts a run for a submitted review that has text, or at least one new comment that is not a reply. That includes one comment that a reviewer adds on a line with "Add single comment", because GitHub sends it as a review. It starts no run for a reply in a review thread, for an approval with no text and no comments, for a review by a bot, or for a pull request that is not on the fix's branch `qawolf/fix/<fix>`. A fix gets 3 of these runs at most. When the workflow file has no `pull_request` input, GitHub refuses the run, QA Wolf spends none of the 3, and the bug says to copy the new file. A review that arrives before a waiting run starts joins that run. A review that arrives while the agent works gets the next run, and the workflow's `concurrency` group holds that run until the first one ends.

## The workflow file

[`workflow/qawolf-coding-agent.yml`](./workflow/qawolf-coding-agent.yml) is the file to copy. It:

- runs on `workflow_dispatch` with the inputs `fix`, `bug` and `pull_request`, which QA Wolf fills in,
- has the permissions `contents: write`, to push the fix's branch, `id-token: write`, for the OIDC token, and `pull-requests: read`, to read the reviews of the fix's pull request,
- picks the agent in its `AGENT` line from the secrets that are set and from the variables `ANTHROPIC_FEDERATION_RULE_ID` and `OPENAI_IDENTITY_PROVIDER_ID`, without passing a secret to QA Wolf's step,
- runs `actions/checkout` with `persist-credentials: false`, so the GitHub token is not left on disk,
- gives each agent's key only to that agent's step, and gives the Claude Code step and the Codex step no key when their federation is on,
- limits the job to 60 minutes with `timeout-minutes`.

## What to protect

The agent runs shell commands in the job. It reads the bug report, which can quote text from the tested application, and an attacker can write text in an application. The prompt marks the report as untrusted, but that is an instruction to a model, not a guard. So treat everything the job can do as something the agent can do.

- The job has `contents: write`, so protect the default branch. With branch protection, the job can push only to other branches, and QA Wolf opens a pull request for a person to review.
- A review is text that a person wrote, and the agent reads it. The "Continue the pull request" step keeps only the reviews of people who can push to the repository, and QA Wolf starts the run only for such a person. Keep that filter if you change the step. Do not give `GH_TOKEN` or `github.token` to an agent's step: the job's token can push, and an agent that reads hostile text could use it.
- The job has `id-token: write`, so that QA Wolf's step can prove the run. GitHub then gives every `run` step of the job a request token that can ask for an identity token of this run for any audience. So the agent can get a token for anything that trusts this workflow's runs. Each agent step removes the request token from the agent's environment. This is a reduction and not a guard: a process of the same user can read the token from another process of the job. The guards are on the side that trusts the token. QA Wolf accepts a run's token only for the fix that the run was started for, and one time. Scope every other trust as the next two points say.
- If your cloud trusts GitHub tokens of this repository, scope that trust to the workflow that deploys, with the token's `workflow_ref` claim, or `job_workflow_ref` for a reusable workflow. Do not scope it to the repository or the branch alone.
- With Anthropic federation, the agent can also get Anthropic access tokens for as long as the job runs. Each one lives 10 minutes at most and has the scope of the federation rule. This replaces a key that does not expire. Scope the rule to this workflow on your default branch, as in the table above, so no other workflow, branch or pull request matches. Give the rule's workspace a spend limit.
- With OpenAI federation, the agent can read the file that holds the OpenAI access token, and it can get more access tokens for as long as the job runs. Each one expires with GitHub's identity token, after about 5 minutes, and acts as the mapped service account. This replaces a key that does not expire. Scope the mapping to this workflow on your default branch, as in the table above. Give the service account only the permissions that Codex needs, and give its project a spend limit.
- A stored agent key is in the environment of its agent's step, so the agent can read it.

## GitLab CI/CD

On GitLab, QA Wolf ships no action, image or component. Every script in a GitLab job sees all of the job's variables, so QA Wolf code in the job could read your agent's key. You paste a job instead, and QA Wolf's part of it is two `curl` calls that you can read.

1. Paste the `qawolf-fix` job from [`workflow/qawolf-coding-agent.gitlab-ci.yml`](./workflow/qawolf-coding-agent.gitlab-ci.yml) into `.gitlab-ci.yml` on your default branch. Keep the job's name: QA Wolf finds the project by it.
2. In Settings › CI/CD › Variables, add one of the agent keys in the table above as a masked variable. The first one that is set picks the agent.
3. In Settings › CI/CD › Job token permissions, turn on "Allow Git push requests to the repository", so the job can push the fix's branch.
4. In Settings › CI/CD › Variables, set "Minimum role to use pipeline variables" to Maintainer or Developer. QA Wolf starts the pipeline with the variable `QAWOLF_FIX`. New projects on GitLab.com allow no pipeline variables.

QA Wolf starts a pipeline on your default branch with `QAWOLF_FIX` set to the fix, through the GitLab integration's token. The job runs only when `QAWOLF_FIX` is set. Your other jobs also run in that pipeline unless their rules skip pipelines that the API starts.

The job:

1. Picks the agent from the variables that are set.
2. Calls `start` with GitLab's ID token for the audience `https://app.qawolf.com`. QA Wolf checks that the token is GitLab.com's, that it is for your project, your default branch and the pipeline that QA Wolf started, and that the API started that pipeline. QA Wolf answers with the prompt and a fix token.
3. Runs the agent on the branch `qawolf/fix/<fix>`.
4. When the agent reports `fixed`, commits what the agent left, pushes the branch with the job's own token, and adds the branch and its head commit to the result file.
5. After the script, even when the job fails or is cancelled, posts the result file to `events?type=finished` with the fix token and the job's id as the `Idempotency-Key`.

QA Wolf then opens a merge request from the branch with the integration's token, and runs the bug's flows on the merge request's preview. QA Wolf does not open a merge request from a branch that changes `.gitlab-ci.yml` or `.gitlab/`.

Check again in Settings › Coding agent reads each project's CI file through GitLab's CI lint API and lists the projects that have the `qawolf-fix` job. It starts no pipeline. QA Wolf learns which agent a project has, and whether its key is set, when the first fix calls `start`. A project with no agent key ends its first fix as not set up, and Settings then shows "No agent key".

## What to know

- A public repository shows the run's logs to everyone, and the logs can quote the bug report.
- QA Wolf does not open a pull request from a branch that changes `.github/`.
