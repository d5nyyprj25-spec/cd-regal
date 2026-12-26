# CD-Regal

Private Web-App, die deine Spotify-Alben als CDs in einem Holzregal zeigt: https://d5nyyprj25-spec.github.io/cd-regal/

- `index.html`: die ganze App (Aussehen und Code), ohne Build-Schritt
- `assets/`: Schriften (Lizenz in `schriften-LICENSE.txt`) und Holzmaserung (hell: Eiche, dunkel: Nussbaum)
- `icon.png`, `manifest.json`: für den Home-Bildschirm

## Was im Regal steht

Gespeicherte Alben und Alben, aus denen mindestens drei Songs gelikt sind. Hörspiele werden automatisch ausgeblendet.

## Dienste

- **Spotify**: Alben, Likes und Hörverlauf (nur lesend)
- **Deezer**: Genres und Tempo, daraus werden die Stimmungen grob geschätzt. Läuft in einem abgeschotteten Rahmen ohne Zugriff auf die Spotify-Anmeldung.
- **Cloudflare-Worker** (`CLOUD` in `index.html`): gleicht Fächer, Sprache, Genre, Stimmungen, Ausgeblendetes und Hörverlauf zwischen Geräten ab. Er liegt bei Cloudflare unter dem Namen `cd-regal`, nicht in diesem Repo.
