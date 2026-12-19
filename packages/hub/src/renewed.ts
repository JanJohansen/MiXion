// A server with a certificate that is renewed now and then, for the hub and the Host (DESIGN 12.6).

import { readFileSync } from "node:fs";

export interface CertificateFiles {
  /** In PEM format. They are read again when they have been renewed. */
  certFile: string;
  keyFile: string;
  /** How often to see if they have been. */
  checkMs?: number;
}

interface Tls {
  cert: string;
  key: string;
}

interface Server {
  port?: number;
  stop(closeConnections: boolean): Promise<void>;
}

export interface RenewedServer {
  readonly port: number;
  stop(): Promise<void>;
}

/** `open` starts a server on this port. It is used again after the certificate has been renewed. */
export function serveWithCertificate(
  { certFile, keyFile, checkMs = 60 * 60 * 1000 }: CertificateFiles,
  startPort: number,
  open: (port: number, tls: Tls) => Server,
  warn: (text: string) => void,
): RenewedServer {
  const read = (): Tls => ({ cert: readFileSync(certFile, "utf8"), key: readFileSync(keyFile, "utf8") });
  let tls = read();
  let server = open(startPort, tls);
  const port = server.port!;

  // A renewed certificate needs a new server. The clients reconnect by themselves.
  const timer = setInterval(async () => {
    try {
      const now = read();
      if (now.cert === tls.cert && now.key === tls.key) return;
      await server.stop(true);
      try {
        server = open(port, now);
        tls = now;
      } catch (error) {
        server = open(port, tls);
        throw error;
      }
    } catch (error) {
      warn(`The renewed certificate is not used: ${(error as Error).message}`);
    }
  }, checkMs);

  return {
    port,
    stop: () => {
      clearInterval(timer);
      return server.stop(true);
    },
  };
}
