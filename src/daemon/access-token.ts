const MAX_TOKEN_CHARS = 4_096;

/** Removes an optional daemon API token from the environment before child processes inherit it. */
export function takeAccessToken(environment: NodeJS.ProcessEnv): string | undefined {
  const token = environment.OHMYGAME_DAEMON_TOKEN;
  delete environment.OHMYGAME_DAEMON_TOKEN;
  if (token && token.length > MAX_TOKEN_CHARS) throw new Error("The daemon access token is too long");
  return token;
}
