// Whether somebody has continued in spite of the browser's warning about MiXion's certificate (DESIGN 12.6).

/** Just after a page has been opened, the browser may only say that there was an unknown error. */
const TRIES = 5;
const AGAIN_MS = 2000;

/**
 * A page cannot ask what the browser thinks of a certificate. But browsers like Chrome refuse a service
 * worker after such a warning. Any other answer counts as trust, since a wrong warning would be worse.
 */
export async function isUntrusted(): Promise<boolean> {
  if (location.protocol !== "https:" || !("serviceWorker" in navigator)) return false;
  for (let tries = 1; tries <= TRIES; tries++) {
    try {
      const { fingerprint } = await (await fetch("/certificate.json", { cache: "no-store" })).json();
      // With a certificate from somebody else, there is no file to install.
      if (!fingerprint) return false;
      const worker = await navigator.serviceWorker.register("/trusted.js", { scope: "/trusted/" });
      await worker.unregister();
      return false;
    } catch (error) {
      const { name, message } = error as Error;
      if (name === "SecurityError" && message.includes("SSL certificate error")) return true;
    }
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
  }
  return false;
}
