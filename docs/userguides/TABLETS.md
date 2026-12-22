# Use MiXion on a tablet or a phone

Tablets and phones at home need a certificate from MiXion, so that the connection is encrypted and the browser allows the microphone and H.264 video. It is made once, and one file is installed on each device. [DESIGN.md](../DESIGN.md), 12.6, tells how it works. With a domain name, nothing has to be installed: see [LETSENCRYPT.md](LETSENCRYPT.md).

## On the computer where MiXion runs

1. Open **Administration**, and then **System**. Under "Tablets and phones" is the address that this computer has on the network, and its name.
2. Press **Let other devices in, and restart**. If Windows asks, let Bun use private networks. The ports are 7401 and 7421.
3. **Reserve the address** for this computer in the router, so that it stays the same.

System then shows the addresses, and the **fingerprint** of the file that each device gets. On a computer without a screen, `bun mixion certificate` does the same, and MiXion must be restarted after it.

From then on, other devices at home can reach MiXion. Each browser must still be approved.

## On each tablet

`<address>` is the one that System shows. **Begin with the page in step 1,** and not with MiXion itself. Somebody who opens MiXion at once, and continues in spite of the warning, gets in without the certificate. In Chrome and Edge, a line at the top then says so, with a link to that page.

1. Open `https://<address>:7401/certificate` in Chrome, or in Safari on an iPad. The browser warns this first time. Continue anyway.
2. Download the file, and install it as the page says. On Android this is in Settings: search for "CA certificate". The device needs a screen lock.
3. **Compare the fingerprint** on the tablet with the one under System, on the computer itself. If they are not the same, remove the certificate again.
4. Close the browser completely, and open `https://<address>:7401`. There must be no warning. If MiXion was open while the file was installed, its connection can be broken for a moment, and an answer that is being read aloud then stops.
5. Approve the tablet in Administration, under **Clients**. The profile **User** can use everything, but not change dashboards, flows or agents.
6. **Turn on the microphone and the speaker** in MiXion, in **Settings** on the tablet. Give it a name, such as "Tablet in the kitchen", allow the microphone when the browser asks, and press "Test the speaker". Then hold the microphone among the icons and ask something.
7. **To have MiXion as an app,** without the address bar, choose "Install" or "Add to home screen" in the menu of Chrome. Choose light or dark in **Settings** before that, since the bar at the bottom keeps the colour it was installed with. It is approved already. Google makes the package for Android, and is then told the address of MiXion at home. Choose "Create shortcut" if you do not want that.
8. If the tablet has a kiosk browser, try the same address there.

## If something does not work

- **The page does not open.** The firewall of the computer may stop it. In Windows, let ports 7401 and 7421 in on private networks. Also see that the tablet is on the same network, since a network for guests often cannot reach the others.
- **System says that the computer no longer has the address.** Press "Change the addresses", and use those that were found. The tablets keep their file, but must open the new address, and be approved again there.
- **The kiosk browser still warns.** Some apps that show web pages do not use certificates that a person has installed. Look for a setting about certificates in the app. Otherwise a certificate from Let's Encrypt is needed, see [LETSENCRYPT.md](LETSENCRYPT.md).
- **Firefox on Android** does not use the file either, unless a setting says so.
- **The tablet is silent after it has been started,** until somebody touches the page. All browsers do that. A kiosk browser may have a setting that lets pages play audio by themselves.
- **The voice stops for moments, or in the middle of an answer.** The speech may be made too slowly, such as when OmniVoice and a large model for agents share a graphics card. Turn OmniVoice off in Audio and try again, see [MODELS.md](MODELS.md).

## Good to know

- **MiXion renews its own certificate.** The file on the tablets lasts for 10 years.
- **Other names and addresses** can be used, such as `192.168.1.10, mixion.lan`. If it asks to make a new file, that must be installed on all tablets.
- **The file is only good for names used at home, and for addresses.** If somebody steals its key, it still cannot be used to imitate an ordinary web site. The key is in the data folder and in backups, so keep both safe.
- **A browser that continues in spite of the warning** may also get the microphone. That is fine for a quick try, but not every day, since it would also accept a stranger.
- **The voice goes on while another page or app is shown,** at least in Chrome on Android.
- **To close MiXion to other devices again,** press "Close to other devices" under System. The tablets need nothing new if they are let in again.

Tried with a Galaxy Tab A9+, Android 16 and Chrome 159: the certificate, talking with an agent, and MiXion as an app. Not tried yet: a kiosk browser, an iPad, and a voice while the screen is off.
