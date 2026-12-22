export async function runDoctor(checks, say) {
    let passed = 0;
    for (const { name, tryNext, check } of checks) {
        try {
            say(`ok    ${name}: ${await check()}`);
            passed += 1;
        }
        catch (error) {
            say(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
            say(`      try: ${tryNext}`);
        }
    }
    return passed > 0 && passed === checks.length;
}
//# sourceMappingURL=doctor.js.map