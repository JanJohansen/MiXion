// Runs a program, and ends it when the input of this one ends: bun guard.ts <program> <arguments>
// That also happens if the connector is killed. The program would otherwise go on for ever, and
// keep the graphics card filled.

const child = Bun.spawn(process.argv.slice(2), { stdin: "ignore", stdout: "inherit", stderr: "inherit" });
process.stdin.on("end", () => child.kill()).resume();
process.exit(await child.exited);

export {};
