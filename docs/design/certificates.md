# Certificates

A part of the [design](../DESIGN.md), which tells where each section is.

### 12.6 Certificates

Keys are sent when connecting, so connections must be encrypted. Browsers also allow microphone and camera access, and decode H.264, only over HTTPS or on localhost. The hub and the Host therefore need a certificate that clients trust. There are three ways to get one, and all give ordinary files, so a home can change from one to another.

**MiXion's own certificate** (decided on 2026-12-19, for tablets that only are used at home). It needs no domain name, open port, account or internet, but one file must be installed once on each phone and tablet.

An administrator makes it in Administration, under System, with "Let other devices in". The command does the same, for a computer without a screen:

```
bun mixion certificate                          for the address and the name of this computer
bun mixion certificate 192.168.1.10 tablet.lan  for others
```

- **MiXion is its own certificate authority.** It makes a **root certificate**, which is the file for the tablets and lasts for 10 years, and a **server certificate**, which the hub and the Host use. They are in `certificate/` in the data folder.
- **It is used from the next start,** which the page does at once. Until then, no other machine can reach MiXion (13.1).
- **An address is enough.** Without names, the certificate is for the address that the computer has on the network, and for its name with `.local`, which newer devices can find. The address should be reserved in the router. MiXion says so at the start, and under System, if the computer no longer has it. Other names can be chosen later, and the tablets need nothing new.
- **The server certificate lasts for 90 days,** and the Host makes a new one when 30 days are left. The tablets do not notice, since they trust the root.
- **The root can only be used for a home.** Whoever has its key could otherwise pretend to be any web site to the tablets. The root therefore has a list of the names it may be used for: those that end with `.local`, `.lan`, `.home`, `.internal` and `.home.arpa`, and any other names that were given when the root was made. It is only for web servers, and not for programs or e-mail. Browsers check this. A name outside the list needs a new root, which must be installed again. The page asks before it makes one, and the command needs `--new`. Addresses are not limited, since Bun and others cannot check such a limit, and then refuse all addresses. Web sites on the internet are opened by their names, so this matters little.
- **The key of the root stays in the data folder,** and is in backups, so that a restored MiXion still works with the tablets. A backup already has to be kept where nobody else can read it.

- **It can be closed again,** so that only this computer can use MiXion. The root is kept, so tablets that have its file need nothing new when they are let in again.

**The object `host/network`,** of the standard type `Network@1`, is what the page uses. It needs `admin`, and is closed to agents.

| Port | |
|---|---|
| `certificate` | which one is used now: `none`, `own`, `letsencrypt`, or `files` that were given at the start |
| `names`, `suggested`, `lost` | what is in MiXion's own, what the computer has now, and addresses that are used but that it no longer has |
| `needsRestart` | something was changed, which is used after a restart |
| `allow` | a call that makes the certificate for some names. If the installed file is not for one of them, it tells which, and makes nothing until it is called with `isNew`. It is refused if another program has the ports, since MiXion would not start again |
| `close` | a call that turns it off |

With `files`, both calls are refused, since it was decided where they came from. The keys are only in files, and never in a port.

**How a tablet gets the file.** [TABLETS.md](../userguides/TABLETS.md) is the guide for people. The Host has a page for it, `https://<address>:7401/certificate`, with the file and what to do on Android, iPad and Windows. The browser warns the first time, since it does not trust MiXion yet. Somebody in the network could then give it another file, so the page asks the person to compare the **fingerprint** with the one in Administration, under System, on the computer itself.

A browser also has a button to continue in spite of the warning. It should not be used every day, since it would also accept a stranger.

**The page around the apps tells somebody who has continued** (agreed on 2026-12-19). A line at the top has a link to `/certificate`, also while the browser waits for approval, since the file should be installed before the browser gets its key. It can be closed until the page is loaded again.

- **How it knows:** a page cannot read what the browser thinks of a certificate. But browsers like Chrome refuse to register a service worker after such a warning, and say that there was a certificate error. The page tries with `/trusted.js`, which is empty and is for no page, and removes it at once if it was accepted. Just after a page has been opened, Edge sometimes only told about an unknown error, so the page tries up to 5 times, with 2 seconds between.
- **Only that error counts.** With another browser, or any other error, nothing is shown, since a wrong warning would be worse. It was tried in Edge: with trust, after the real warning, and when all errors are ignored. Safari and Firefox have not been tried.
- **It only asks over HTTPS, and with MiXion's own certificate,** since `/certificate` has nothing to offer with another one.

**What to know:** Firefox on Android, and some apps that show web pages, do not use certificates that a person has installed, unless a setting says so. A program in Bun or Node gets the file with `NODE_EXTRA_CA_CERTS`. An ESP32 has it in its program.

**A domain name you own, with Let's Encrypt** (decided on 2026-12-19). Nothing has to be installed on the devices, so this suits guests, and apps that only trust known authorities. The router must send one port from the internet to MiXion.

```
bun mixion certificate --letsencrypt mixion.example.com --test  only tries it
bun mixion certificate --letsencrypt mixion.example.com         gets the certificate
```

1. A DNS record, added once, gives the name the public address of the home. Inside the home, the router gives the same name the address of the computer, so that devices reach MiXion directly.
2. The router sends port 80 from the internet to port 7480 on the computer. `--check-port` chooses another.
3. MiXion asks for a certificate. Let's Encrypt connects to port 80 and reads a code, to see that MiXion has the name (the HTTP-01 method).
4. The hub and the Host use the certificate, with the ports 7401 and 7421, as they use the other one.

- **The hub and the web pages cannot be reached from the internet.** Port 7480 has a small server of its own, which only runs while a certificate is made, usually for less than a minute. It knows one path with one code, and answers 404 to everything else. At other times nothing listens there.
- **Port 80 cannot be limited to Let's Encrypt.** They check from several places, and do not tell which. A reverse proxy can later have port 80, and pass `/.well-known/acme-challenge/` on to port 7480.
- **The name becomes public,** since all such certificates are listed. They cannot be for all names under a domain (`*`), which needs a DNS record for each renewal.
- **MiXion renews it** when a third of its time is left, whatever that time is, since Let's Encrypt makes it shorter in the coming years. It looks at the start and every 12 hours. Each certificate has a new key.
- **If that fails, the old one is used,** and it tries again 12 hours later. The reason is printed, and Administration warns under System when less than a quarter of the time is left.
- **`--test` uses Let's Encrypt's test server,** which has much higher limits. It shows if the name, the router and the firewall are right, and changes nothing.
- **Files:** `letsencrypt/` in the data folder has the certificate, its key, the key of the account, the names and the port. No e-mail address is given.
- **The command that was run last decides.** `bun mixion certificate` goes back to MiXion's own certificate, and tablets that have its file need nothing new.

[LETSENCRYPT.md](../userguides/LETSENCRYPT.md) is the guide for people.

**A certificate from somewhere else.** The files are given with `--hostname`, `--cert` and `--key`, which are used instead of the others. This is the way for a program that answers with DNS records, which needs no open port and can make certificates for `*`. Some routers block names that point to addresses in the home, and then need an exception.

All certificates are read again every hour, so a renewed one is used without a restart.
