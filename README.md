# CD-Regal

Private Web-App, die deine Spotify-Alben als CDs in einem Holzregal zeigt: https://d5nyyprj25-spec.github.io/cd-regal/

- `index.html`: die ganze App (Aussehen und Code), ohne Build-Schritt
- `assets/`: Schriften (Lizenz in `schriften-LICENSE.txt`), Holzmaserung (hell: Eiche, dunkel: Nussbaum) und Putz für die Wand
- `assets/barcode.*`: Barcode-Leser (zxing-wasm, Lizenz daneben), wird erst beim Scannen geladen
- `worker/cd-regal.js`: Code des Cloudflare-Workers
- `assets/qr.mjs`: erzeugt den QR-Code zum Verbinden ([uqr](https://github.com/unjs/uqr), Lizenz daneben)
- `sw.js`: lässt die App ohne Internet starten und merkt sich gesehene Cover
- `anleitung/`: Anleitung mit Installation für iPhone und Android, verlinkt in den Einstellungen
- `platte.png`, `manifest.json`: für den Home-Bildschirm

## Was im Regal steht

Gespeicherte Alben, Alben mit genug gelikten Songs (einstellbar, normal ab 3) und eingetragene echte CDs. Hörspiele werden automatisch ausgeblendet.

Echte CDs lassen sich einzeln oder viele hintereinander scannen. Bei einer Serie läuft die Kamera weiter, die Suche passiert nebenher. Noch nicht zugeordnete Barcodes merkt sich das Gerät, auch wenn das Spotify-Limit erreicht ist. Ersatzwege: Foto vom Barcode oder die Nummer eintippen. Kennt Spotify einen Barcode nicht, fragt die App MusicBrainz, Deezer, Apple Music, die Deutsche Nationalbibliothek und zuletzt Discogs (der Zugangsschlüssel liegt als Secret `DISCOGS` im Worker) nach Künstler und Titel.

CDs ohne Spotify lassen sich in ihren Einstellungen später mit einem Album bei Spotify verknüpfen, und ein fehlendes Cover kann man fotografieren. Das Foto liegt beim Worker unter einer zufälligen Adresse.

„Habe ich die schon?“ prüft einen Barcode gegen das eigene Regal und die Familienregale, ohne etwas einzutragen.

## Schallplatten und Wunschliste

Beim Eintragen wählt man CD oder Schallplatte. Sobald eine Platte im Regal steht, erscheint darüber der Umschalter „Alles, CDs, Platten“. Spotify-Alben zählen zu den CDs. Wer ein Album als beides besitzt, sieht es unter „Alles“ einmal, als Platte mit Aufkleber.

Die Wunschliste ist eine eigene Ansicht. Ihr Link (`?wunsch=…`) ist unabhängig vom Link zum Regal. Wer ihn öffnet, kann Geschenke reservieren. Reservierungen liegen in der D1-Datenbank `cd-regal` und stehen nie in den eigenen Angaben, damit es eine Überraschung bleibt. Trägt man etwas Gewünschtes ein, verschwindet der Wunsch.

## Zum Stöbern

Unten liegen die Bereiche Regal, Entdecken, Wünsche und Familie, in der Mitte das Plus zum Eintragen. Im Regal wechselt man oben zwischen Rücken und Covern.

- **Entdecken**: CD des Tages, Merkstapel, Neuheiten, Stimmungen und Rückblick
- **Neu von deinen Künstlern**: Alben und EPs aus den letzten zwölf Monaten, die noch fehlen. Je Künstler wird höchstens einmal in der Woche nachgesehen, für die 80 wichtigsten Künstler. Gespeichert wird das nur auf dem Gerät
- **Kurz reinhören**: 30 Sekunden je Song beim geöffneten Album, auch ohne Spotify
- **Rückblick** (unter Entdecken): meistgehörte Alben, Künstler, Genres und Jahrzehnte. Antippen filtert das Regal
- **Einstellungen** (Zahnrad oben): Aussehen (Holz, Wand, Stapel, Farbe oder Kiste zum Durchblättern), Hell oder Dunkel je Gerät, gelikte Songs, Ausgeblendetes, Geräte verbinden und Sicherung
- **CD des Tages**: am liebsten eine, die zwei Monate nicht lief
- **Regale vergleichen**: im Familienregal nach „Nur bei …“ und „Beide“ filtern, Alben von dort auf den eigenen Merkstapel legen
- **Nach Jahrzehnt**: Jahre kommen von Spotify und lassen sich in den Album-Einstellungen berichtigen

## Geräte verbinden

Geräte mit demselben Spotify-Konto gleichen sich von selbst ab. Mit einem Code geht es auch ohne Spotify-Anmeldung und unabhängig vom Spotify-Limit. Der Code gehört zum Spotify-Konto des Geräts, das ihn erstellt hat. Auf dem Server liegt nur sein Hash. Antwortet Spotify beim Erstellen wegen des Limits nicht, bekommt der Code vorerst ein eigenes Konto und wird später automatisch verknüpft. Albumliste, Genres und Hörhäufigkeit werden dann zusätzlich online gespeichert, damit andere Geräte das Regal zeigen können.

## Dienste

- **Spotify**: Alben, Likes, Hörverlauf und Albumsuche. Gelesen wird immer, geschrieben nur, wenn in den Einstellungen „Gescannte Alben auch bei Spotify speichern“ eingeschaltet ist.
- **Deezer**: Hörproben, neue Alben der Künstler, Genres und Tempo, daraus werden die Stimmungen grob geschätzt. Läuft in einem abgeschotteten Rahmen ohne Zugriff auf die Spotify-Anmeldung.
- **MusicBrainz**: Name zu Barcodes, die Spotify nicht kennt. Übertragen wird nur der Barcode.
- **Cloudflare-Worker** `cd-regal`: gleicht die eigenen Angaben zwischen Geräten ab und stellt geteilte Regale bereit.

Wichtig: Den Worker immer vor der App veröffentlichen. Fassungen vor App-Version 8 überschreiben bei unbekannten Wegen wie `/wish` den eigenen Datenstand. Er braucht die KV-Bindung `REGAL`, das Secret `DISCOGS` und die D1-Bindung `DB` (Tabelle steht oben im Worker-Code). Mit der Variable `ALLOWED` (Spotify-Benutzernamen, mit Komma getrennt) dürfen nur diese Konten den Online-Speicher und den Discogs-Schlüssel nutzen. Ohne sie kommt jeder mit einem Spotify-Konto hinein.
