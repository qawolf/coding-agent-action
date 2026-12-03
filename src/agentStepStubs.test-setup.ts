export const promptText = "Fix the bug.";
export const requestToken = "github-request-token";
export const requestUrl = "https://github.example/idtoken?api-version=2";
export const identitySubject = "repo:acme@1/web@2:ref:refs/heads/main";

const identityPayload = Buffer.from(
  JSON.stringify({ aud: "https://api.anthropic.com", sub: identitySubject }),
).toString("base64url");

export function identityTokenNumber(count: number): string {
  return `header.${identityPayload}.signature-${count}`;
}

export const openAiRefusal = "No service account mapping matches the token";

export const agentStub = `#!/bin/bash
env > "$STUB_DIR/agent-environment"
printf '%s\\n' "$@" > "$STUB_DIR/agent-arguments"
cat > "$STUB_DIR/agent-prompt"
record_two_reads() {
  local first later tries=0
  first=$(cat "$1")
  later=$first
  while [ "$later" = "$first" ] && [ "$tries" -lt 100 ]; do
    /bin/sleep 0.05
    later=$(cat "$1")
    tries=$((tries + 1))
  done
  printf %s "$first" > "$STUB_DIR/first-$2"
  printf %s "$later" > "$STUB_DIR/later-$2"
}
if [ -n "$ANTHROPIC_IDENTITY_TOKEN_FILE" ]; then
  record_two_reads "$ANTHROPIC_IDENTITY_TOKEN_FILE" identity-token
fi
access_token_file=$(sed -n 's/.*auth\\.args=\\["\\(.*\\)"\\]$/\\1/p' "$STUB_DIR/agent-arguments")
if [ -n "$access_token_file" ]; then
  record_two_reads "$access_token_file" access-token
fi
exit "\${AGENT_EXIT_CODE:-0}"
`;

export const curlStub = `#!/bin/bash
case "$*" in *cursor.com*) exit 0 ;; esac
echo "$*" >> "$STUB_DIR/curl-calls"
case "$*" in *auth.openai.com/oauth/token*)
  call_number=$(wc -l < "$STUB_DIR/curl-calls" | tr -d ' ')
  cat > "$STUB_DIR/exchange-request-$call_number"
  if [ "$OPENAI_REFUSES_EXCHANGE" = true ]; then
    echo "{\\"error\\":\\"invalid_grant\\",\\"error_description\\":\\"${openAiRefusal}\\"}"
  else
    echo "{\\"access_token\\":\\"access-token-$call_number\\"}"
  fi
  exit 0 ;;
esac
[ "$GITHUB_REFUSES_IDENTITY_TOKEN" = true ] && exit 22
echo "{\\"value\\":\\"header.${identityPayload}.signature-$(wc -l < "$STUB_DIR/curl-calls" | tr -d ' ')\\"}"
`;

export const sleepStub = `#!/bin/bash
exec /bin/sleep 0.05
`;
