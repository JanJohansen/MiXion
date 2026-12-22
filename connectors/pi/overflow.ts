// Lets Pi notice that a session has become larger than the context of the model (DESIGN 14.9).

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

/** What Seppia answers. Pi knows the texts of many other model providers. */
const NOT_KNOWN_TO_PI = /prompt has [\d,]+ tokens; the model context is [\d,]+/i;
/** Pi compacts the session and tries again when an error has this text. */
const KNOWN_TO_PI = "context length exceeded";

export const tellOverflow: ExtensionFactory = (pi) => {
  pi.on("message_end", ({ message }) => {
    if (message.role !== "assistant" || message.stopReason !== "error") return;
    const { errorMessage = "" } = message;
    if (!NOT_KNOWN_TO_PI.test(errorMessage)) return;
    return { message: { ...message, errorMessage: `${errorMessage} (${KNOWN_TO_PI})` } };
  });
};
