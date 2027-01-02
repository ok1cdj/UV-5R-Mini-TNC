# How it works

For those who want to change the app or the page. What it is and how to install it: [README](README.md).

## Build it yourself

`python3 mkapp.py` writes `build/softtnc.app.txt`, all the files as one text. Open it in the App builder of your firmware,
[Open UV-5R Mini](https://megathelegend.github.io/Open-UV5R-Mini/remote.html#make) or [SQ3A Edition](https://uv5r.sq3a.pl/remote.html#make), build it and upload it. Connect the radio before
building: without one the builder allows 16 KB, this app has more, and it says `the app could not be put together`.
Raise `version` in `softtnc/manifest.json` and `APP_VERSION` in `softtnc/softtnc.c` together. The site reads two numbers only: 1.0, 1.1.

## The app

- **Sound.** The radio chip's audio and the right output of the processor's DAC meet before the volume knob. With bit 21 of DAA_CON1 off the DAC lets go, and the
  converter reads the sound inside, on channel 15, at 24 kHz.
- **Receiving.** Two demodulators, one on the sound as it is and one after a pre-emphasis. If the FCS is wrong, one bit that is wrong or missing is looked for, beginning
  with the weakest.
- **What Bluetooth costs.** Each connection event takes 13 samples, found in a recording. They are filled in with a straight line. A battery reading stops the sampling for
  10.5 ms about every 6 s; the system fills that in itself.
- **The link.** The radio asks for 240 ms and may skip six events while it has nothing to send. Samples lost a second, measured with an iPad:

  | Interval | Events skipped | Samples a second | Packets of 64 |
  | --- | --- | --- | --- |
  | 255 ms | 0 | 52 | 49 |
  | 255 ms | 3 | 23 | |
  | 255 ms | 6 | 13 | 58 |
  | 510 ms | 0 | 28 | |
  | 1005 ms | 0 | 16 | |

  What the phone sends may wait up to 1.8 s.
- **BLUETOOTH in the radio's menu.** On, the system advertises its serial link every 100 ms, also while a phone is connected to the app. Samples lost a second on Open UV-5R Mini
  1.0.28, 2026-12-29, without the battery readings:

  | Version | Menu on | Menu off |
  | --- | --- | --- |
  | 0.92 | 113 | 7 |
  | 0.93 | 11 | 12 |

  0.93 is a Bluetooth app to the system (`APP_BT`) and ends that link when it opens (`BT_Init(0)`), unless somebody is connected to it. The system starts it again after the app.
- **Repeated samples.** 1.0.28 puts the last sample in for lost ones itself, so the app's own straight line is not used there. 0.93 makes a line of 3 to 47 equal ones in a row. It does so
  in the main loop: the first try did it in the timer's interrupt, which then came too late itself and lost 90 samples a second.
- **Packets wait for the end of the transmission** (0.91), 10 s at most, before they go to the phone. Long frames of a test BBS received, repeats counted too:

  | Version, events skipped | Alone or first | Right after another |
  | --- | --- | --- |
  | 0.9, 3 | 12 of 13 | 1 of 6 |
  | 0.91, 3 | 14 of 18 | 8 of 12 |
  | 0.91, 6 | 23 of 29 | 22 of 25 |

  The page used to ask for 3 events during a connection. It does not any more.
- **Transmitting.** The chip's one-tone generator, keyed bit by bit. Six frames can wait (four up to 0.94). Before each keying: no packet heard for 500 ms, then p-persistence.
  The system transmits on the VFO only. From 0.94, with the source APRS or a typed frequency, the app puts that frequency into the VFO for the time of one packet (plain FM, no
  shift, no tone) and then puts the VFO back; the system's TX lock is asked about that frequency. Only for a phone, after key 0. The cable has no such key, so it stays with the VFO.
- **Several frames in one keying** (0.95). Frames of a connection that wait one after another go out together: TXDELAY once, three flags between two, up to 700 bytes and 5 s. UI frames
  (APRS) go each by itself, and the cable's never with the phone's. A keying waits only for the rest of a frame
  the phone is in the middle of, up to 0.5 s after its last bytes. It does not wait for frames not begun.
  A window of four frames of 128 bytes that waits whole takes about 4.5 s on the air, one by one about 6.8 s.
- **The repair** of one wrong or missing bit is for UI frames and, from 0.95, for I frames of a connection. Only those with plain text (ASCII) are repaired.
- **Frames** of 15 bytes and more without the FCS pass both ways, so connected mode works.

## KISS commands

Port 0: data, TXDELAY, P and SLOTTIME. SetHardware (6) has five of its own, on the cable and over Bluetooth:

| Bytes | What |
| --- | --- |
| `D`, `d` | starts and ends a line of diagnostics, each 0.5 s on the cable and 2 s over Bluetooth |
| `I240 6` | asks for a connection interval in ms, and events that may be skipped |
| `0xEA` and 4 bytes | listens on that frequency: Hz, the highest byte first, 130 to 520 MHz (from 0.94) |
| `0xEB` | back to the frequency chosen on the radio |

`0xEA` and `0xEB` are those of [kiss-tnc-hw-cmd](https://github.com/islandmagic/kiss-tnc-hw-cmd); the descriptor `0x2901` of the characteristic written to says so (`Write KISS data:01`).
Packets given before the command go out first, on the frequency before (10 s at most). The frequency is not kept, and it ends when the phone that set it goes, or with UP, DOWN or
typed digits. Key 0 is for the frequency it was pressed on, so a phone that sets another one listens there and transmits after 0 again. The cable may transmit where it set the frequency itself.
0 held for 2 s (0.96) keeps the leave in the app's settings (`txf`). It holds only while the source chosen on the radio has that frequency, so not after `0xEA` from elsewhere.

The line is `D` and 29 numbers (26 in 0.94, 21 up to 0.93): ms, longest gap between two ticks (0.1 ms), longest tick (0.1 ms), overruns, restarts, samples missing, frames with a bad FCS, packets, repaired,
blocks lost to battery readings, interval (ms), events skipped, frames without room, sources on channel 15, swing of the sound, samples filled in, samples filled in by the
system, the latest a bit was keyed (0.01 ms), frames transmitted, repeated samples made a line, BLUETOOTH in the menu (1 on, 2 its link left on), data frames that came from the phone,
what became of the last 15 of them (two bits each, the newest lowest: 0 waits, 1 sent, 2 refused), why the last refused one was (`NO_KEY0` and on in `softtnc.c`), whether the phone may
transmit, the frequency (10 Hz units), whether the input is the soldered wire, the longest wait for more bytes from the phone since the last line (ms; within a frame, or while one of its
frames waits; up to 3 s, none over a transmission), and how many frames the last keying had.

## The page

`docs/packet.js` is KISS and AX.25 frames, `docs/link.js` the connection (AX.25 2.0, modulo 8, two frames of 128 bytes under way, 8 tries), `docs/ble.js` Bluetooth, `docs/ui.js` the
page, `docs/texts.js` its words. It does not answer stations that call it. From 0.94 the radio tells what became of each packet, and why; with older ones a packet counts as
transmitted when the radio's own count goes up, so one refused just before can be taken for it.

It is served by GitHub Pages from `docs/` at <https://uv5r-tnc.ok1cdj.com/>. Umami counts visits there; call signs, packets and the position are not sent there. The position comes from the browser, which may ask a service of its
own for it.

To try a change: `python3 -m http.server 8000 -d docs`, then <http://localhost:8000>. After it run `python3 tests/setversion.py`, or browsers keep the old copy.

## Tests

`app_host.py` needs the firmware's sources: a clone of [Open-UV5R-Mini-SQ3A](https://github.com/kosonowski/Open-UV5R-Mini-SQ3A) next to this repository, or its place in `UV5R_FW`.

```
python3 tests/app_host.py             # the app with a made-up radio, PC and phone
node tests/packet_test.mjs            # KISS and AX.25 frames
node tests/link_test.mjs              # two stations on a channel that loses and repeats frames
python3 tests/page_e2e.py             # the page with a made-up radio and BBS; needs Chrome; --shots DIR
python3 tests/setversion.py --check
python3 tests/icon.py                 # draws the icon; needs Pillow
```
