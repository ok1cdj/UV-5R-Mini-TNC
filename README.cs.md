# SOFT TNC pro Baofeng UV-5R Mini

> [!IMPORTANT]
> **Není potřeba žádná úprava rádia.** Nic se nepájí a rádio se neotevírá.

KISS TNC pro APRS a paket rádio, 1200 Bd (Bell 202, AX.25), pro rádia s firmwarem [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini)
nebo s jeho verzí [SQ3A Edition](https://github.com/kosonowski/Open-UV5R-Mini-SQ3A). Přijaté pakety předává telefonu nebo počítači přes Bluetooth nebo programovací kabel a jejich pakety vysílá.

## 💻 [Otevřít webovou appku: uv5r-tnc.ok1cdj.com](https://uv5r-tnc.ok1cdj.com/)

Paketový terminál, zprávy APRS, slyšené stanice na mapě a výpis provozu přes Bluetooth. Stačí Chrome na počítači nebo na Androidu, nic se neinstaluje.

## 🔌 Bluetooth, nebo kabel

SOFT TNC umí přijímat i vysílat oběma způsoby. Webová appka používá Bluetooth. Po programovacím kabelu je rádio sériový KISS TNC pro programy v počítači:
[jak ho připojit](#po-kabelu).

## 📻 Nainstalovat SOFT TNC do rádia

Vyberte stránku firmwaru, který máte v rádiu: **[Open UV-5R Mini](https://megathelegend.github.io/Open-UV5R-Mini/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)** nebo **[SQ3A Edition](https://uv5r.sq3a.pl/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)**. [Postup](#použití) je níže.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/ok1cdj)

[English](README.md) · [Jak to funguje (anglicky)](INSIDE.md)

![Webová appka spojená přes rádio se zkušební BBS](pictures/live-en.png)

Skutečné spojení: SOFT TNC 0.91 v UV-5R Mini a malá zkušební BBS na PC s IC-705, obojí do umělé zátěže. Stránka umí i česky.

<img src="pictures/radio.jpg" width="260" alt="Rádio se SOFT TNC: pakety zkušební BBS na displeji">

Pakety z BBS na displeji rádia.

## Proč další TNC

Jiné appky přijímají FSK modemem uvnitř rádiového čipu, který pro AX.25 není dělaný. Tahle čte přijatý zvuk a dekóduje ho programem.

| Signál z IC-705 do umělé zátěže | Přijato |
| --- | --- |
| SOFT TNC 0.93 na Open UV-5R Mini 1.0.28, připojené Bluetooth, v menu rádia *BLUETOOTH* zapnuté | 61 z 64 |
| SOFT TNC 0.93 na SQ3A Edition 2.2.9b, totéž, dvě série | 52 a 60 z 64 |
| SOFT TNC 0.94 na SQ3A Edition 2.4.0, totéž, dvě série | 55 a 56 z 64 |
| SOFT TNC 0.94 na Open UV-5R Mini 1.0.29b, totéž | 55 z 64 |
| SOFT TNC 0.8 na SQ3A Edition 2.2.9b, připojené Bluetooth | 57 z 64 |
| SOFT TNC 0.92 na 1.0.28, v menu *BLUETOOTH* zapnuté | 39 z 64 |
| SOFT TNC 0.92 na 1.0.28, v menu *BLUETOOTH* vypnuté | 55 z 64 |
| TNC BLE 0.6 (modem v čipu) | 0 z 5 |
| Appka APRS v SQ3A 2.2.9b (modem v čipu) | 0 z 10 |

Těch 64 paketů napodobuje osm druhů stanic: čisté, zašuměné, tiché, dlouhé, s hodinami o 1,5 % vedle a další. Druhé dvě appky dostaly 25. 12. 2026 obyčejné pakety.
Jiní s nimi mají výsledky lepší: autor TNC BLE uvádí [asi 6 z 10](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/164).

### Vyzkoušeno v éteru

<img src="pictures/air.jpg" width="300" alt="Rádio venku, na displeji pakety přijaté na 144,800 MHz">

Rádio ten den, s prvními 17 pakety.

29. 12. 2026 venku na 144,800 MHz: verze 0.93 na Open UV-5R Mini 1.0.28, webová appka přes Bluetooth.

- Za 20 minut přijato 116 paketů od 34 značek, přímo i přes převaděče. Kolik jich uniklo, nevíme.
- Vyslaná poloha se za čtyři sekundy vrátila přes převaděč.
- Službě WXNOW v síti APRS došla zpráva, potvrdila ji a její odpověď dorazila.
- Pro vysílání to bylo slabé místo: ze 17 vysílání se přes převaděč vrátila dvě a dvě další zprávy zůstaly bez potvrzení.

**Je to beta.** Vyzkoušená je na dvou rádiích NRFB, s SQ3A Edition 2.2.9b a 2.4.0 a s Open UV-5R Mini 1.0.28 a 1.0.29b. Verze 0.94 je vyzkoušená na SQ3A Edition 2.4.0 (příjem, vysílání ze stránky na 144,800 s VFO naladěným jinam, nastavení kmitočtu ze stránky) a na Open UV-5R Mini 1.0.29b (příjem, vysílání ze stránky). Nevyzkoušené je rádio NRF. Terminál na stránce je vyzkoušený se zkušební BBS na IC-705 a od G4GBA se skutečným nodem LinBPQ a jeho BBS (GB7MXM, verze 0.94). [Napište mi](https://github.com/ok1cdj/UV-5R-Mini-TNC/issues), když to zkusíte.

S touto BBS a verzí 0.91 došlo 45 z 54 vyslaných dlouhých rámců (128 bajtů textu). Ostatní spojení zopakuje, takže text dorazí celý, jen pomaleji.

## Použití

1. Otevřete stránku Apps firmwaru, který máte v rádiu, s předvyplněným repozitářem: **[Open UV-5R Mini](https://megathelegend.github.io/Open-UV5R-Mini/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)** nebo **[SQ3A Edition](https://uv5r.sq3a.pl/remote.html?add=ok1cdj/UV-5R-Mini-TNC#apps)**. Stiskněte Add, připojte
   rádio a nainstalujte SOFT TNC. Na stránce Open UV-5R Mini ji vyhledejte, je i v jejím katalogu. Když tam je ještě 0.93, klepněte na řádek (ne na Install) a pro 0.94 vyberte v *Source*
   `ok1cdj/UV-5R-Mini-TNC`. Ručně totéž: vložte `https://github.com/ok1cdj/UV-5R-Mini-TNC`.
   29. 12. 2026 měla stránka SQ3A soubory pro překlad appek pro 2.2.9b, ale pro 2.3.4 až 2.3.8 na serveru chyběly a instalace končí chybou `404`. Opravit to jde jen na té stránce,
   v rádiu se nic nezmění.
2. Otevřete v rádiu SOFT TNC. Od verze 0.93 je v menu rádia pod *BLUETOOTH*, ne pod *APPS*. Klávesa V/M zapne Bluetooth appky.
   *BLUETOOTH* v menu může zůstat zapnuté: 0.93 po dobu svého běhu vypne vlastní spojení firmwaru, kvůli kterému 0.92 ztrácela hodně paketů. Když dole svítí `MENU: BLUETOOTH OFF`,
   byl na to spojení někdo připojený a appka ho nechala být: odpojte se a otevřete ji znovu. S verzí 0.92 *BLUETOOTH* v menu vypněte.
3. Otevřete [webovou appku](https://uv5r-tnc.ok1cdj.com/) a připojte se k `UV5R TNC`. Nic se nepáruje. V Chromu na Linuxu nejdřív zapněte
   `chrome://flags/#enable-experimental-web-platform-features`.

**Vysílání z telefonu a ze stránky:** zmáčkněte v rádiu 0, po každém otevření appky znovu, protože se může připojit kdokoli v dosahu. Rádio vysílá na kmitočtu, který poslouchá
(APRS 144,800 MHz, VFO, nebo zadaný), jakmile je kanál volný. Výkon je ten, který je nastavený u VFO. Když paket neodejde, stránka napíše proč.
Verze 0.93 a starší vysílají jen se zdrojem VFO: nalaďte VFO na 144,800 bez odskoku a tónu, v appce ho vyberte šipkou a pak zmáčkněte 0.

**Zapamatování pro jeden kmitočet** (0.96): podržte 0 na 2 s. Rádio ukáže `TX KEPT 144.950` a na tomhle kmitočtu smí telefon vysílat i po dalším otevření appky. Jinde ne
a program ho tam přeladit a vysílat nemůže. Další stisk 0 vysílání vypne a zapamatování zruší. Myslete na to, že se při otevřené appce může připojit kdokoli v dosahu. Vyzkoušeno na jednom rádiu (Open UV-5R Mini 1.0.29b).

**Kmitočet z programu** (od 0.94). Program, který umí nastavit kmitočet přes KISS (příkaz `0xEA`), může rádio přeladit; na displeji je pak `SET`. Pro vysílání tam zmáčkněte znovu 0.
Po odpojení, nebo šipkou, se vrátí kmitočet zvolený v rádiu. S programem někoho jiného to vyzkoušené není.
Na stránce jsou předvolby APRS EU (144.800), APRS USA (144.390) a ISS (145.825). Vlastní přidáte tlačítkem *Uložit…*; zůstanou jen v prohlížeči.

**Poloha.** Na stránce v záložce APRS zvolte Polohu a pak *Zjistit polohu*, nebo ji napište. Dokud nestisknete Vyslat, nic se neodešle; potom je veřejná i s vaší značkou.
Prohlížeč si polohu pamatuje pro příště, vymazáním pole ji zapomene. Před vysláním z jiného místa ji zjistěte znovu.

**Stanice a zprávy.** Záložka Stanice ukazuje slyšené stanice a objekty, v prohlížeči zůstanou 90 dní (mobilní hodinu od posledního slyšení), a zobrazí je i na mapě (ta potřebuje internet). Tlačítko *Zpráva*
u stanice otevře konverzaci: zpráva se vysílá nejvýš čtyřikrát, dokud ji stanice nepotvrdí. Provoz jde uložit do souboru.

**Terminál.** Pod terminálem jsou tlačítka s příkazy pro node a BBS, jak je zná LinBPQ; jiné systémy je mohou mít jiné. Ta s `…` jen předvyplní řádek, ostatní se hned odešlou.
Vlastní přidáte pod *Vlastní příkazy*, zůstanou jen v prohlížeči.

**Vysílá, ale nic nepřijímá?** Podívejte se na třetí řádek displeje rádia. Když začíná `PC6`, stiskněte jednou A/B: tenhle vstup potřebuje připájený drát a rádio si volbu pamatuje. Od verze 0.95 se appka před přepnutím zeptá a stránka na tenhle vstup upozorní.
Když začíná `DAC`, stiskněte A/B dvakrát, příjem se tím spustí znovu.

**Spojení** (0.95). Rámce spojení, které čekají v rádiu, odejdou jedním vysíláním, takže program, který jich pošle víc najednou, potřebuje méně času. Čekat jich může šest.
Přijaté rámce s jedním chybným nebo chybějícím bitem se opraví, jako dřív jen pakety APRS. Vyzkoušeno na dvou rádiích (SQ3A Edition a Open UV-5R Mini 1.0.29b) se zkušební BBS: až tři rámce v jednom vysílání.

**PocketPacket.** [PocketPacket](https://github.com/BubsGarage/PocketPacket) pro Android tuhle službu Bluetooth zná. Před voláním stiskněte na rádiu 0: PocketPacket se nedozví, že rádio vysílat nesmí,
a ohlásí jen `NO ANSWER`. Zjištěno z jeho zdrojového kódu, nevyzkoušené.

**Jiné programy.** Packet Commander na iPadu přes appku přijímá. Služba Bluetooth je podle
[aprs-specs](https://github.com/hessu/aprs-specs/blob/master/BLE-KISS-API.md), takže další programy, které ji znají, by měly fungovat; vyzkoušené nejsou.

### Po kabelu

1. Připojte programovací kabel (konektor K1) a otevřete SOFT TNC. Bluetooth k tomu potřeba není.
2. V programu zvolte sériový KISS TNC na portu kabelu (`COM5`, `/dev/ttyUSB0`), 115200 Bd, 8N1, port KISS 0.
3. Pro vysílání po kabelu musí být zdroj VFO (šipky). Klávesa 0 platí jen pro Bluetooth.

Nejdřív zavřete kartu App builderu a další stránky, které kabel používají. Příjem i vysílání po kabelu jsou vyzkoušené zkušebními skripty na Linuxu, s programem pro APRS
nebo paket rádio zatím ne.

## Klávesy

| Klávesa | Co dělá |
| --- | --- |
| nahoru, dolů | poslouchá na kmitočtu APRS (144,800 MHz), VFO, nebo na zadaném |
| šest číslic | kmitočet v kHz |
| V/M | zapne a vypne Bluetooth, pamatuje si to |
| 0 | povolí a zakáže vysílání z telefonu a ze stránky: na chvíli ukáže kmitočet, pak červeně `TX ON` (do verze 0.95 `BT+`); podržením na 2 s si to rádio pro tenhle kmitočet zapamatuje (0.96) |
| MENU | filtry příjmu STD nebo FLAT; `+` s opravou jednotlivých bitů |
| `*` | smaže výpis a počítadla |
| A/B | zvuk z procesoru (`DAC`), nebo po dvojím stisku z [připájeného drátu](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/RX-WIRE.md), pokud ho rádio má |
| `#` | posílá do kabelu přijatý zvuk místo KISS |
| EXIT | konec, rádio se vrátí ke svému nastavení |

## Poděkování

- [TNC BLE](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps), KD8IAY: jak na tomto rádiu vysílat AFSK a vlastní služba Bluetooth v appce. Z repozitáře
  [UV-5R-Mini-Apps](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps).
- [Bandit](https://github.com/cvhviz/Open-UV5R-Mini), cvhviz: přijatý zvuk čtený uvnitř procesoru.
- [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini), MegaTheLEGEND a další: firmware, jeho AX.25 a demodulátor.
- [Codgers Packet Terminal](https://codgerchat.org.uk/page3.htm), Charles, G4GBA: tlačítka s příkazy pod terminálem a rada, když není nic slyšet.

## Licence

[Licence Open UV-5R Mini](LICENSE.md): MIT s Commons Clause a podmínkou uvést původ. Můžete to používat, měnit a sdílet, ne prodávat.

73, OK1CDJ
