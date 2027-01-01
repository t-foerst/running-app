# Lauffreunde

Lauf-Tracker für eine Freundesgruppe: Android-App mit automatischem Abgleich aus Health Connect
und dieselbe Oberfläche als PWA (Läufe von Hand eintragen). Daten liegen in Firebase
(`running-587cf`, Firestore in Frankfurt).

- Web/PWA: <https://running-587cf.web.app>
- Android: `npm run apk` erzeugt `lauffreunde.apk` zum Verschicken

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/` | Oberfläche (React), für Web und App identisch |
| `src/model.ts`, `src/badges.ts` | Statistik und Abzeichen-Regeln, reine Funktionen mit Tests |
| `src/db.ts` | Firestore-Zugriff |
| `android/app/src/main/java/` | Kotlin: Health Connect lesen, stündlicher Hintergrund-Abgleich |
| `firestore.rules` | Zugriffsregeln, darin auch das Admin-Passwort |

Punkte und Abzeichen werden nirgends gespeichert, sondern aus Läufen und Regeln berechnet.
Änderungen im Admin-Bereich wirken deshalb sofort und rückwirkend.

## Befehle

```sh
npm install
npm run dev      # lokal entwickeln (arbeitet auf der echten Datenbank!)
npm test
npm run deploy   # Tests, Build, Web + Regeln veröffentlichen (nutzt die gcloud-Anmeldung)
npm run apk      # signierte APK bauen; "npm run apk debug" für den Debug-Build
```

Der APK-Build erwartet JDK 21 in `~/.local/opt/jdk-21` und das Android-SDK in `~/Android/Sdk`
(oder `JAVA_HOME`/`ANDROID_HOME`). Die Oberfläche steckt in der APK: Nach Änderungen braucht
das Web ein `deploy` und die App eine neue APK. Abzeichen sind Daten und brauchen beides nicht.

## Signaturschlüssel

`secrets/` ist nicht in Git. **Unbedingt sichern:** Ohne diesen Schlüssel lassen sich
installierte Apps nicht mehr aktualisieren, alle müssten neu installieren.

## Wie Läufe aus Health Connect übernommen werden

- Laufen und Laufband; Läufe ohne Distanz werden übersprungen und in der App gemeldet.
- Zeitlich überlappende Einträge (Uhr + Strava usw.) gelten als ein Lauf, der mit den besten Daten gewinnt.
- Distanz wird aus den Rohdaten summiert. Die Summenfunktion von Health Connect zählt nur Apps
  aus der Prioritätenliste des Nutzers und wäre sonst leer.
- Bei feinen Messdaten wird die schnellste Teilstrecke berechnet (schnellste 10 km in einem
  15-km-Lauf), sonst und bei Handeinträgen zählt das Durchschnittstempo.
- In der App gelöschte Läufe bleiben gelöscht; in Health Connect gelöschte verschwinden.
- Testläufe (nur Debug-Build, vorher WRITE-Rechte per `pm grant` geben):
  `adb shell am broadcast -n de.lauffreunde.app/.SeedReceiver --es do add`

## Sicherheit

Es gibt absichtlich keine echten Konten. Wer die Adresse kennt, kann alles sehen und unter jedem
Namen eintragen. Nur Abzeichen sowie Umbenennen/Entfernen von Personen sind serverseitig an das
Admin-Passwort gebunden. Passwort ändern: in `firestore.rules`, dann `npm run deploy`, und in der
Firebase-Konsole die Sammlung `admins` leeren, damit sich alle neu anmelden müssen.
