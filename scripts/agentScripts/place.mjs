// Where the browser tests work: never in the folder that MiXion itself runs from.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** For pictures and the data of a test. */
export const here = (process.env.AGENT_SCRIPTS_PLACE ?? join(tmpdir(), "mixion-agent-scripts")).replaceAll("\\", "/");
/** A copy of the repository, made by copy.mjs. */
export const root = `${here}/copy`;
mkdirSync(here, { recursive: true });
