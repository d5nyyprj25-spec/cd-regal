# CD-Regal

Private Web-App, die deine Spotify-Alben als CDs in einem Holzregal zeigt: https://d5nyyprj25-spec.github.io/cd-regal/

- `index.html`: die ganze App (Aussehen und Code), ohne Build-Schritt
- `assets/`: Schriften (Lizenz in `schriften-LICENSE.txt`) und Holzmaserung (hell: Eiche, dunkel: Nussbaum)
- `assets/barcode.*`: Barcode-Leser (zxing-wasm, Lizenz daneben), wird erst beim Scannen geladen
- `worker/cd-regal.js`: Code des Cloudflare-Workers
- `assets/qr.mjs`: erzeugt den QR-Code zum Verbinden ([uqr](https://github.com/unjs/uqr), Lizenz daneben)
- `sw.js`: lässt die App ohne Internet starten und merkt sich gesehene Cover
- `icon.png`, `manifest.json`: für den Home-Bildschirm

## Was im Regal steht

Gespeicherte Alben, Alben mit genug gelikten Songs (einstellbar, normal ab 3) und eingetragene echte CDs. Hörspiele werden automatisch ausgeblendet.

Echte CDs lassen sich einzeln oder viele hintereinander scannen. Bei einer Serie läuft die Kamera weiter, die Suche passiert nebenher. Noch nicht zugeordnete Barcodes merkt sich das Gerät, auch wenn das Spotify-Limit erreicht ist. Ersatzwege: Foto vom Barcode oder die Nummer eintippen. Kennt Spotify einen Barcode nicht, fragt die App MusicBrainz, Deezer, Apple Music, die Deutsche Nationalbibliothek und zuletzt Discogs (der Zugangsschlüssel liegt als Secret `DISCOGS` im Worker) nach Künstler und Titel.

CDs ohne Spotify lassen sich in ihren Einstellungen später mit einem Album bei Spotify verknüpfen, und ein fehlendes Cover kann man fotografieren. Das Foto liegt beim Worker unter einer zufälligen Adresse.

„Habe ich die schon?“ prüft einen Barcode gegen das eigene Regal und die Familienregale, ohne etwas einzutragen.

## Zum Stöbern

- **Rückblick** (Knopf oben): meistgehörte Alben, Künstler, Genres und Jahrzehnte. Jeder Streifen in den Diagrammen ist ein Album in seiner Coverfarbe, Antippen filtert das Regal
- **Aussehen**: Holzregal, Wandbord, Stapel oder Farbwand, jeweils mit Rücken- und Cover-Ansicht
- **CD des Tages**: steht vorne auf dem Regal, am liebsten eine, die zwei Monate nicht lief
- **Regale vergleichen**: im Familienregal nach „Nur bei …“ und „Beide“ filtern, Alben von dort auf den eigenen Merkstapel legen
- **Nach Jahrzehnt**: Jahre kommen von Spotify und lassen sich in den Album-Einstellungen berichtigen

## Geräte verbinden

Geräte mit demselben Spotify-Konto gleichen sich von selbst ab. Mit einem Code geht es auch ohne Spotify-Anmeldung und unabhängig vom Spotify-Limit. Der Code gehört zum Spotify-Konto des Geräts, das ihn erstellt hat. Auf dem Server liegt nur sein Hash. Antwortet Spotify beim Erstellen wegen des Limits nicht, bekommt der Code vorerst ein eigenes Konto und wird später automatisch verknüpft. Albumliste, Genres und Hörhäufigkeit werden dann zusätzlich online gespeichert, damit andere Geräte das Regal zeigen können.

## Dienste

- **Spotify**: Alben, Likes, Hörverlauf und Albumsuche. Gelesen wird immer, geschrieben nur, wenn beim Scannen „Auch in meiner Spotify-Bibliothek speichern“ eingeschaltet ist.
- **Deezer**: Genres und Tempo, daraus werden die Stimmungen grob geschätzt. Läuft in einem abgeschotteten Rahmen ohne Zugriff auf die Spotify-Anmeldung.
- **MusicBrainz**: Name zu Barcodes, die Spotify nicht kennt. Übertragen wird nur der Barcode.
- **Cloudflare-Worker** `cd-regal`: gleicht die eigenen Angaben zwischen Geräten ab und stellt geteilte Regale bereit.

Wichtig: Den Worker immer vor der App veröffentlichen. Eine alte Worker-Fassung kennt neue Wege wie `/share` oder `/cover` nicht und würde dann den eigenen Datenstand überschreiben.
