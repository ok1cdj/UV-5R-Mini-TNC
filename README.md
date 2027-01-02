# SOFT TNC for the Baofeng UV-5R Mini

> [!IMPORTANT]
> **No hardware modification needed.** Nothing to solder, the radio stays closed.

A KISS TNC for APRS and packet radio, 1200 Bd (Bell 202, AX.25), for radios with the [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini) firmware
or its [SQ3A Edition](https://github.com/kosonowski/Open-UV5R-Mini-SQ3A). It hands the packets to a phone or a computer over Bluetooth, or over the programming cable,
and transmits theirs.

## 💻 [Open the web app: uv5r-tnc.ok1cdj.com](https://uv5r-tnc.ok1cdj.com/)

A packet terminal, APRS messages, the stations heard on a map, and a list of the traffic, over Bluetooth. Chrome on a computer or on Android, nothing to install.

## 🔌 Bluetooth or cable

SOFT TNC works both ways, receiving and transmitting. The web app uses Bluetooth. Over the programming cable the radio is a serial KISS TNC for programs on a computer:
[how to connect it](#over-the-cable).

## 📻 Install SOFT TNC on the radio

Pick the page of the firmware that is in your radio: **[Open UV-5R Mini](https://megathelegend.github.io/Open-UV5R-Mini/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)** or **[SQ3A Edition](https://uv5r.sq3a.pl/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)**. [Steps](#use) below.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/ok1cdj)

[Česky](README.cs.md) · [How it works](INSIDE.md)

![The web app connected to a test BBS through the radio](pictures/live-en.png)

A real connection: SOFT TNC 0.91 in a UV-5R Mini, and a small test BBS on a PC with an IC-705, both on dummy loads.

<img src="pictures/radio.jpg" width="260" alt="The radio with SOFT TNC: packets of the test BBS on the display">

Packets of that BBS on the radio's display.

## Why another TNC

Other apps receive with the FSK modem inside the radio chip, which was not made for AX.25. This one reads the received sound and decodes it in software.

| Signal from an IC-705 into a dummy load | Received |
| --- | --- |
| SOFT TNC 0.93 on Open UV-5R Mini 1.0.28, Bluetooth connected, *BLUETOOTH* in the radio's menu on | 61 of 64 |
| SOFT TNC 0.93 on SQ3A Edition 2.2.9b, the same, two runs | 52 and 60 of 64 |
| SOFT TNC 0.94 on SQ3A Edition 2.4.0, the same, two runs | 55 and 56 of 64 |
| SOFT TNC 0.94 on Open UV-5R Mini 1.0.29b, the same | 55 of 64 |
| SOFT TNC 0.8 on SQ3A Edition 2.2.9b, Bluetooth connected | 57 of 64 |
| SOFT TNC 0.92 on 1.0.28, *BLUETOOTH* in the menu on | 39 of 64 |
| SOFT TNC 0.92 on 1.0.28, *BLUETOOTH* in the menu off | 55 of 64 |
| TNC BLE 0.6 (the chip's modem) | 0 of 5 |
| The APRS app of SQ3A 2.2.9b (the chip's modem) | 0 of 10 |

The 64 packets imitate eight kinds of station: clean, noisy, quiet, long, with a clock 1.5 % off and others. The other two apps got plain packets, on
2026-12-25. Others report better results with them: the author of TNC BLE [about 6 of 10](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/164).

### Tried on the air

<img src="pictures/air.jpg" width="300" alt="The radio outdoors, packets received on 144.800 MHz on its display">

The radio that day, with the first 17 packets.

On 2026-12-29, outdoors on 144.800 MHz: 0.93 on Open UV-5R Mini 1.0.28, the web app over Bluetooth.

- 116 packets received in 20 minutes, from 34 call signs, direct and through digipeaters. How many were missed is not known.
- A position went out and came back through a digipeater four seconds later.
- A message to the APRS service WXNOW was acknowledged, and its answer arrived.
- It was a weak spot for transmitting: 2 of 17 transmissions were heard back from a digipeater, and two other messages got no acknowledgement.

**This is a beta.** It was tried on two NRFB radios, with SQ3A Edition 2.2.9b and 2.4.0 and with Open UV-5R Mini 1.0.28 and 1.0.29b. 0.94 was tried on SQ3A Edition 2.4.0 (receiving, transmitting from the web page on 144.800 with the VFO elsewhere, setting the frequency from the page) and on Open UV-5R Mini 1.0.29b (receiving, transmitting from the web page). Not tried: an NRF radio.
The page's terminal was tried with a test BBS on the IC-705, and by G4GBA with a real LinBPQ node and its BBS (GB7MXM, 0.94). [Tell me](https://github.com/ok1cdj/UV-5R-Mini-TNC/issues) if you do.

With that BBS and 0.91, 45 of 54 long frames (128 bytes of text) were received. The connection repeats the others, so the text arrives whole, but slower.

## Use

1. Open the Apps page of the firmware in your radio with this repository filled in: **[Open UV-5R Mini](https://megathelegend.github.io/Open-UV5R-Mini/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)** or **[SQ3A Edition](https://uv5r.sq3a.pl/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)**. Press Add, connect the
   radio and install SOFT TNC. On the Open UV-5R Mini page search for it: its own catalogue has SOFT TNC too. If that is still 0.93, tap the row (not Install) and pick
   `ok1cdj/UV-5R-Mini-TNC` under *Source* for 0.94. The same by hand: paste `https://github.com/ok1cdj/UV-5R-Mini-TNC`.
   On 2026-12-29 the SQ3A page had the files to build apps for 2.2.9b, but those for 2.3.4 to 2.3.8 were missing on its server and it stops there with `404`. Only that page can
   put it right; the radio is not changed.
2. Open SOFT TNC on the radio. From 0.93 it is under *BLUETOOTH* in the radio's menu, not under *APPS*. V/M turns the app's Bluetooth on.
   *BLUETOOTH* in the menu may stay on: 0.93 ends the firmware's own link while it is open, which cost 0.92 many packets. If the row at the bottom says `MENU: BLUETOOTH OFF`,
   somebody was connected to that link and it was left alone: disconnect and open the app again. With 0.92 turn *BLUETOOTH* off in the menu.
3. Open the [web app](https://uv5r-tnc.ok1cdj.com/) and connect to `UV5R TNC`. No pairing. On Linux first enable
   `chrome://flags/#enable-experimental-web-platform-features` in Chrome.

**To transmit from a phone or the page** press 0 on the radio, anew each time the app is opened: anybody near can connect. The radio transmits on the frequency it listens on
(APRS 144.800 MHz, the VFO's, or the typed one) as soon as the channel is free, with the power set for the VFO. If a packet does not go out, the page says why.
0.93 and older transmit with the source VFO only: tune the VFO to 144.800 without a shift or a tone, pick it in the app with UP or DOWN, then press 0.

**To keep that for one frequency** (0.96) hold 0 for 2 s: the radio shows `TX KEPT 144.950` and transmits there for a phone after the next openings too. Elsewhere it does not,
and a program can't bring it there. Pressing 0 again turns transmitting off and forgets it. Keep in mind that anybody near can connect while the app is open. Tried on one radio (Open UV-5R Mini 1.0.29b).

**The frequency from a program** (from 0.94). A program that can set the frequency over KISS (command `0xEA`) may retune the radio; the display then says `SET`. To transmit there press 0 again.
After disconnecting, or with UP or DOWN, the frequency chosen on the radio is back. Not tried with somebody else's program yet.
The page has presets for APRS EU (144.800), APRS USA (144.390) and ISS (145.825). Add your own with *Save…*; they stay in the browser only.

**Your position.** On the page's APRS tab pick Position, then *Find my position* or type it in. Nothing is sent before you press Transmit; then it is public with your
call sign. The browser remembers the position for the next time; empty the field to forget it. Find it again before you transmit from another place.

**Stations and messages.** The Stations tab lists the stations and objects heard, kept in the browser for 90 days (mobile ones for an hour after they were last heard), and shows them on a map (the map needs the internet). *Message*
at a station opens the conversation: a message is transmitted up to four times, until the station acknowledges it. The traffic can be saved to a file.

**Terminal.** Under the terminal there are buttons with commands for a node and a BBS, as LinBPQ knows them; other systems may have different ones. Those with `…` only fill in the line, the others are
sent at once. Add your own under *Your own commands*; they stay in the browser only.

**It transmits but hears nothing?** Look at the third line of the radio's display. If it starts with `PC6`, press A/B once: that input needs the soldered wire, and the radio remembers the choice. From 0.95 the app asks before it goes there, and the page says when it is there. If it starts
with `DAC`, press A/B twice, which starts the receiver again.

**Connections** (0.95). Frames of a connection that wait in the radio go out in one transmission, so a program that sends several at once needs less time. Six can wait.
Received ones with one wrong or missing bit are repaired, as APRS packets were before. Tried on two radios (SQ3A Edition and Open UV-5R Mini 1.0.29b) with a test BBS: up to three frames in one transmission.

**PocketPacket.** [PocketPacket](https://github.com/BubsGarage/PocketPacket) for Android knows this Bluetooth service. Press 0 on the radio before you call: PocketPacket does not learn that the radio may not transmit
and says only `NO ANSWER`. This is from its source code; not tried.

**Other programs.** Packet Commander on an iPad receives through it. The Bluetooth service is that of
[aprs-specs](https://github.com/hessu/aprs-specs/blob/master/BLE-KISS-API.md), so others that know it should work; they were not tried.

### Over the cable

1. Connect the programming cable (K1 plug) and open SOFT TNC. Bluetooth is not needed for it.
2. In the program pick a serial KISS TNC on the cable's port (`COM5`, `/dev/ttyUSB0`), 115200 Bd, 8N1, KISS port 0.
3. To transmit over the cable, the source has to be VFO (UP or DOWN). Key 0 is only for Bluetooth.

Close the tab of the App builder and other pages that use the cable first. Receiving and transmitting over the cable were tried with test scripts on Linux, not yet with
an APRS or packet program.

## Keys

| Key | What |
| --- | --- |
| UP, DOWN | listens on the APRS frequency (144.800 MHz), the VFO's, or the typed one |
| six digits | a frequency in kHz |
| V/M | Bluetooth on or off, kept |
| 0 | lets the phone or the page transmit, or not any more: `TX ON` in red (up to 0.95 `BT+`); held for 2 s, the radio remembers it for this frequency (0.96) |
| MENU | receive filters, STD or FLAT; `+` with the repair of single bits |
| `*` | empties the list and the counters |
| A/B | the sound from the processor (`DAC`), or, pressed twice, from a [soldered wire](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/RX-WIRE.md) if the radio has one |
| `#` | sends the received sound to the cable in place of KISS |
| EXIT | leaves; the radio goes back to its settings |

## Credits

- [TNC BLE](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps) by KD8IAY: how to transmit AFSK on this radio, and an app's own Bluetooth service. From
  [UV-5R-Mini-Apps](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps).
- [Bandit](https://github.com/cvhviz/Open-UV5R-Mini) by cvhviz: the received sound read inside the processor.
- [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini) by MegaTheLEGEND and contributors: the firmware, its AX.25 and its demodulator.
- [Codgers Packet Terminal](https://codgerchat.org.uk/page3.htm) by Charles, G4GBA: the command buttons under the terminal and the advice when nothing is heard.
- [APRS symbols](https://github.com/hessu/aprs-symbols/) by OH7LZB, on the page ([copyright](docs/aprs-symbols-license.txt)).

## Licence

The [Open UV-5R Mini licence](LICENSE.md): MIT with the Commons Clause and a credit condition. You may use, change and share this, but not sell it.

73, OK1CDJ
