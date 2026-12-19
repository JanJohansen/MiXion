// How a tablet gets to trust MiXion's own certificate (DESIGN 12.6): /certificate tells a person what
// to do, /certificate/MiXion.crt is the file, and /certificate.json is for Administration. With
// /trusted.js, a page finds out whether the browser trusts it.

import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { fingerprintOf } from "./certificate";
import { lifeLeft } from "./letsencrypt";

export interface Trust {
  /** Where other machines find the Host. Empty if they cannot. */
  addresses: string[];
  /** Missing if the certificate is from an authority that everybody trusts. */
  rootFile?: string;
  /** What the Host uses. */
  certFile?: string;
}

const FILE = "/certificate/MiXion.crt";
const PROBE = "/trusted.js";

export function answerTrust(path: string, { addresses, rootFile, certFile }: Trust): Response | null {
  // Nothing here is secret: the certificate is sent to everybody who connects.
  const read = () => (rootFile ? readFileSync(rootFile, "utf8") : null);
  if (path === "/certificate.json") {
    const root = read();
    // MiXion's own cannot fail to be renewed, since that asks nobody.
    const other = !rootFile && certFile ? endOf(readFileSync(certFile, "utf8")) : null;
    return Response.json({ addresses, fingerprint: root && fingerprintOf(root), ...other });
  }
  if (path === PROBE) {
    return new Response("// Empty. A browser only registers it as a service worker if it trusts the certificate.\n", {
      headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (path !== "/certificate" && path !== FILE) return null;
  const root = read();
  if (!root) return new Response("MiXion has no certificate of its own here\n", { status: 404 });
  if (path === FILE) {
    return new Response(root, {
      headers: {
        "content-type": "application/x-x509-ca-cert",
        "content-disposition": 'attachment; filename="MiXion.crt"',
      },
    });
  }
  return new Response(pageFor(fingerprintOf(root)), {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "frame-ancestors 'none'" },
  });
}

/** It should be renewed when a third is left, and those from others often are. */
function endOf(certificate: string): { ends: string; isLate: boolean } {
  return { ends: new Date(new X509Certificate(certificate).validTo).toISOString(), isLate: lifeLeft(certificate) < 1 / 4 };
}

/** In four lines, since nobody can compare 32 pairs in one. */
export function linesOf(fingerprint: string): string {
  const pairs = fingerprint.split(":");
  return [0, 8, 16, 24].map((start) => pairs.slice(start, start + 8).join(" ")).join("\n");
}

function pageFor(fingerprint: string): string {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trust MiXion</title>
<style>
  :root { color-scheme: light dark; font: 1.05rem/1.55 system-ui, sans-serif }
  body { max-width: 40rem; margin: 2rem auto; padding: 0 1rem }
  h1 { font-size: 1.6rem }
  h2 { font-size: 1.15rem; margin-top: 2rem }
  a.button { display: inline-block; padding: .7rem 1.2rem; border-radius: .5rem; background: #2563eb; color: #fff;
      text-decoration: none }
  pre { padding: .8rem 1rem; border: 1px solid #8885; border-radius: .5rem; overflow-x: auto; font-size: 1rem }
  details { border-top: 1px solid #8885; padding: .7rem 0 }
  summary { cursor: pointer; font-weight: 600 }
  li { margin: .35rem 0 }
</style>
<h1>Let this device trust MiXion</h1>
<p>This is done once. The browser then opens MiXion without a warning, and can use the microphone.</p>

<h2>1. Get the file</h2>
<p><a class="button" href="${FILE}" download>Download MiXion.crt</a></p>

<h2>2. Install it</h2>
<details id="android">
  <summary>Android</summary>
  <ol>
    <li>Open the device's <b>Settings</b>, and search for <b>CA certificate</b>. It is often under Security and
      privacy, More security settings, Install from device storage.</li>
    <li>Choose <b>CA certificate</b>, and not "VPN and app" or "Wi-Fi". Choose <b>Install anyway</b>.</li>
    <li>Choose <b>MiXion.crt</b> in Downloads.</li>
  </ol>
  <p>The device needs a screen lock for this. It may tell that the network can be monitored. This certificate can
    only be used for names and addresses in a home, and not for web sites on the internet.</p>
</details>
<details id="apple">
  <summary>iPad and iPhone</summary>
  <ol>
    <li>Use Safari for the download, and choose <b>Allow</b>.</li>
    <li>Open <b>Settings</b>, General, <b>VPN &amp; Device Management</b>, choose MiXion, and then <b>Install</b>.</li>
    <li>Open <b>Settings</b>, General, About, <b>Certificate Trust Settings</b>, and turn on MiXion.</li>
  </ol>
</details>
<details id="windows">
  <summary>Windows</summary>
  <ol>
    <li>Open the file, and choose <b>Install Certificate</b> and Current User.</li>
    <li>Choose <b>Place all certificates in the following store</b>, and then <b>Trusted Root Certification
      Authorities</b>.</li>
  </ol>
</details>

<h2>3. Compare the fingerprint</h2>
<p>The device shows the SHA-256 fingerprint of the certificate, when it is installed or in the list of certificates
  of the user. It must be the same as in MiXion on the computer where it runs, in Administration, under System:</p>
<pre>${linesOf(fingerprint)}</pre>
<p>If it is not, remove the certificate again, since somebody else has answered instead of MiXion.</p>

<h2>4. Open MiXion</h2>
<p>Close the browser completely, and open it again. Then go to <a href="/">MiXion</a>. There must be no warning.</p>
<script>
  const system = navigator.userAgent;
  // An iPad says that it is a Mac.
  const id = /Android/.test(system) ? "android" : /iPhone|iPad|Macintosh/.test(system) ? "apple" : "windows";
  document.getElementById(id).open = true;
</script>
</html>
`;
}
