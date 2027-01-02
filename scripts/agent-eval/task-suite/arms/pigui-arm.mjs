// `--arm pigui`: loads the shipped driver's deterministic extensions for the suite.
// Imported from the built driver (run `pnpm --filter @pi-gui/pi-sdk-driver build` first).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { procedureNotesExtension } from "../../../../packages/pi-sdk-driver/dist/procedure-extension.js";
import { projectVerificationExtension } from "../../../../packages/pi-sdk-driver/dist/project-verification.js";

export default (pi) => {
  // The agent runs inside the sandbox cwd; notes live in a throwaway folder there.
  const notes = join(process.cwd(), ".pi", "notes");
  mkdirSync(notes, { recursive: true });
  procedureNotesExtension(notes)(pi);
  projectVerificationExtension(process.cwd())(pi);
};
