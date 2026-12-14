// Runs all checks at the same time: bun run check. It shows only what went wrong, and a summary.

const CHECKS = {
  boundaries: ["run", "check:boundaries"],
  types: ["run", "check:types"],
  vue: ["run", "check:vue"],
  tests: ["run", "check:tests"],
};

const begin = performance.now();
const results = await Promise.all(
  Object.entries(CHECKS).map(async ([name, args]) => {
    const check = Bun.spawn([process.execPath, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    const texts = await Promise.all([new Response(check.stdout).text(), new Response(check.stderr).text()]);
    const isGood = (await check.exited) === 0;
    const output = texts.join("\n");
    const seconds = ((performance.now() - begin) / 1000).toFixed(1);
    const count = /^\s*(\d+) pass$/m.exec(output)?.[1];
    return { isGood, output, line: `${isGood ? "ok    " : "FAILED"} ${name}, ${seconds} s${count ? `, ${count} passed` : ""}` };
  }),
);
for (const { isGood, output } of results) {
  if (!isGood) console.log(output.replace(/^\(pass\).*\r?\n/gm, ""));
}
for (const { line } of results) console.log(line);
process.exit(results.every(({ isGood }) => isGood) ? 0 : 1);

export {};
