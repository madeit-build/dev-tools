export interface Check {
  readonly name: string;
  readonly tryNext: string;
  check(): Promise<string>;
}

export async function runDoctor(
  checks: readonly Check[],
  say: (line: string) => void,
): Promise<boolean> {
  let passed = 0;
  for (const { name, tryNext, check } of checks) {
    try {
      say(`ok    ${name}: ${await check()}`);
      passed += 1;
    } catch (error) {
      say(
        `FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
      say(`      try: ${tryNext}`);
    }
  }
  return passed > 0 && passed === checks.length;
}
