// Divides a browser test into parts, so that one of them can be tried again without the others:
// `node streams.mjs recorder flow`. What is outside the parts is always done.
const chosen = process.argv.slice(2);

/** Call it before anything is started. `onFailure` gets the name of a part, such as for a picture. */
export function divide(names, onFailure) {
  const unknown = chosen.filter((name) => !names.includes(name));
  if (unknown.length > 0) {
    console.log(`There is no part "${unknown.join('", "')}". There are: ${names.join(", ")}`);
    process.exit(2);
  }
  /** A part that fails does not stop those after it, so each must begin by opening its own page. */
  return async function part(name, run) {
    if (!names.includes(name)) throw new Error(`The part "${name}" is not in the list`);
    if (chosen.length > 0 && !chosen.includes(name)) return;
    console.log(`\n--- ${name} ---`);
    const begin = Date.now();
    try {
      await run();
    } catch (error) {
      process.exitCode = 1;
      console.log("FAILED", name, error.message);
      await onFailure(name);
    }
    console.log(`(${name}: ${((Date.now() - begin) / 1000).toFixed(0)} s)`);
  };
}
