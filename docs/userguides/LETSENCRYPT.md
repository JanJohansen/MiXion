# Use a domain name and a certificate from Let's Encrypt

With this, every device trusts MiXion, and nothing is installed on tablets and phones. It suits guests, and apps that do not use a certificate that somebody has installed. [TABLETS.md](TABLETS.md) has the other way, which needs no domain name and no open port.

You need:

- **a domain name,** where you can add one record. Below, the name for MiXion is `mixion.example.com`
- **a public address at home that stays the same**
- **a router** that can send a port to a computer, and give a name another address at home. The steps are for UniFi, such as a Cloud Gateway Ultra. Other routers have the same under other names

## What is open to the internet

**Only port 80, and only to a very small server.** Let's Encrypt connects to it to see that the name is yours. MiXion starts that server when it needs a certificate, usually for less than a minute about every second month. It answers with one code, and knows nothing else. At other times, nothing answers.

**Programs on the internet will try the port.** They try port 80 on every address, also yours today. They cannot reach MiXion's pages or your devices, which have other ports. Never send the ports 7400, 7401, 7420 or 7421 from the internet to the computer.

**The name becomes public,** since all such certificates are in a list that everybody can read. Choose a name that tells nothing.

## Set it up

`<computer>` is the address at home of the computer where MiXion runs, such as 192.168.1.10.

1. **Reserve the address** of the computer in the router. In UniFi, choose the computer under Client Devices, then Settings, and turn on the fixed IP address.
2. **Add the record at whoever keeps your domain:** type **A**, name `mixion`, value your public address. Add no AAAA record.
3. **Give the name the address at home, in the router.** In UniFi, go to **Settings**, then **Policy Table** or **Policy Engine**, depending on the version. Make a new policy or record for **DNS**, of the type **Host (A)**, with the name `mixion.example.com` and the address `<computer>`.
4. **Send port 80 to MiXion, in the router.** At the same place, choose **Port Forwarding**. The port from the internet (WAN) is **80**, the address to forward to is `<computer>`, the port to forward to is **7480**, and the protocol is TCP.
5. **Try it,** on the computer where MiXion runs. If Windows asks, let Bun use private networks.

   ```
   bun mixion certificate --letsencrypt mixion.example.com --test
   ```

   This uses Let's Encrypt's test server, and changes nothing. Repeat it until it says that the test went well. The real one refuses for a while after some mistakes.
6. **Get the certificate.** It shows the terms of Let's Encrypt, and asks if you accept them.

   ```
   bun mixion certificate --letsencrypt mixion.example.com
   ```

7. **Restart MiXion.** Other devices then open `https://mixion.example.com:7401`. Approve each browser in Administration, under Devices, also those that used another address before.

Leave port 80 as it is in the router, since MiXion needs it each time it renews the certificate.

## If something does not work

- **"Let's Encrypt could not connect".** See that port 80 goes to port 7480 on the right computer, and that the firewall of the computer lets Bun in. Let's Encrypt connects from several countries, so turn off blocking of countries in the router. Some internet providers close port 80, or share one public address between several homes. Then this cannot be used.
- **"Something else than MiXion answered".** Another rule in the router has port 80, or the name has an AAAA record.
- **"The name must have an A record".** A new record can take some time before everybody sees it.
- **The test goes well, but a device at home cannot open the page.** Run `nslookup mixion.example.com` on a computer at home. It must show the address at home, and not the public one. This only works for devices that ask the router for names. On Android, turn off **Private DNS** in Settings. In the browser, turn off **Secure DNS**. Content filtering in UniFi can also get in the way.
- **Administration says that the certificate should have been renewed.** Restart MiXion, and read what it prints. It is often the rule for port 80, or a new public address.

## Good to know

- **MiXion renews the certificate by itself,** and tries again every 12 hours if that fails. The old one is used meanwhile.
- **With a reverse proxy,** port 80 can go to that instead. Let it pass everything under `/.well-known/acme-challenge/` on to port 7480 on the computer where MiXion runs. Only pass on that path.
- **If another program has port 7480,** add `--check-port` and another number to the command, and use that in the router too.
- **To go back,** run `bun mixion certificate`, and restart. [TABLETS.md](TABLETS.md) tells the rest. Then remove the rule for port 80 from the router.

Not tried yet: the real Let's Encrypt, and the steps in a UniFi router. They follow what [Ubiquiti](https://help.ui.com/hc/en-us/articles/15179064940439) and others write.
