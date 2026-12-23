let passed = 0;
const failed: string[] = [];
export function ok(cond: unknown, message: string): void {
  if (cond) passed++;
  else failed.push(message);
}
export function same<T>(got: T, want: T, message: string): void {
  ok(JSON.stringify(got) === JSON.stringify(want), `${message}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
}
/** Prints the count and stops the run on any failure. */
export function done(name: string, sentences?: number): void {
  for (const f of failed) console.log(`  FAIL ${f}`);
  console.log(`${failed.length ? "FAIL" : "ok"}  ${name}: ${passed} of ${passed + failed.length} checks${sentences ? ` (${sentences} sentences)` : ""}`);
  if (failed.length) process.exit(1);
}
