# Laufchallenge

Lauf-Tracker (früher „Lauffreunde“, interne Kennung `de.lauffreunde.app`) für eine Freundesgruppe: Android-App mit automatischem Abgleich aus Health Connect
und dieselbe Oberfläche als PWA (Läufe von Hand eintragen). Daten liegen in Firebase
(`running-587cf`, Firestore in Frankfurt).

- Web/PWA: <https://running-587cf.web.app>
- Android: [lauffreunde.apk](https://github.com/t-foerst/running-app/releases/latest/download/lauffreunde.apk), aktualisiert sich danach selbst

Für beides braucht man das Gruppenpasswort.

## Challenge

Gezählt werden nur Läufe aus 2027. Ältere werden weder eingelesen noch angezeigt. Die Seite
„Challenge 2027“ (über die Rangliste) zeigt bis Silvester den Zwischenstand, danach den Endstand.
Für ein neues Jahr `YEAR` in `src/model.ts` und `Syncer.kt` ändern.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/` | Oberfläche (React), für Web und App identisch |
| `src/model.ts`, `src/badges.ts` | Statistik und Abzeichen-Regeln, reine Funktionen mit Tests |
| `src/db.ts` | Firestore-Zugriff |
| `android/app/src/main/java/` | Kotlin: Health Connect lesen, stündlicher Hintergrund-Abgleich |
| `firestore.rules`, `tests/rules.mjs` | Zugriffsregeln und ihre Tests |
| `.github/workflows/release.yml` | Testen, Veröffentlichen, APK-Release |
| `src/duels.ts` | Duelle: Ablauf, Stand und Punkte, mit Tests |

Punkte und Abzeichen werden nirgends gespeichert, sondern aus Läufen, Regeln und Duellen berechnet.
Änderungen im Admin-Bereich wirken deshalb sofort und rückwirkend. Mehrfach erreichbare Abzeichen
lassen sich dort pro Person deckeln (`max`), es zählen dann die ersten.

### Punkte

- **Laufpunkte:** km × (km/h)² / 100 je Lauf, auf eine Nachkommastelle gerundet.
- **Abzeichen:** nach Kategorien sortiert; Kategorie und Abschnitt (Wanderpokal, mehrfach, einmal)
  ergeben sich aus der Regel. Die Reihenfolge lässt sich im Admin-Bereich durch Ziehen ändern.
- **Stufen:** Ein Abzeichen kann mehrere Zielwerte mit eigenen Punkten haben (5, 10, 21, 42 km). Es
  zählt immer die höchste erreichte: bei mehrfach holbaren je Lauf, Woche oder Serie, sonst einmal
  insgesamt. Wanderpokale und von Hand verliehene Abzeichen haben keine Stufen.
- **Duelle:** Alle setzen gleich viel, der Sieger bekommt die Einsätze der anderen, bei Gleichstand
  wird geteilt. Annehmen geht bis zum Ende des ersten Tages, Zusagen sind endgültig. Abgerechnet wird
  nach dem letzten Tag; später eingehende Läufe aus dem Zeitraum ändern das Ergebnis noch.

Ändern sich die Standard-Abzeichen im Code, bietet der Admin-Bereich an, sie zu übernehmen. Von
allein ändert sich in der Datenbank nichts. Neue Abzeichen mit Stufen übernehmen dabei Zielwerte,
Punkte und Deckel der einzelnen Abzeichen, die sie ersetzen (`upgrade` in `src/badges.ts`).

### Bilder

Profilbilder stehen im Personen-Dokument, Bilder zu Läufen (bis zu 4) in der Sammlung `photos`. Beide
werden vor dem Hochladen verkleinert (höchstens etwa 40 bzw. 150 KB) und verlieren dabei Ortsangaben.
Sie liegen in Firestore, weil Firebase Storage nicht mehr zum Gratis-Tarif gehört; dessen 1 GB reicht
für rund 5000 Bilder.

## Befehle

```sh
npm install
npm run dev      # lokal entwickeln (arbeitet auf der echten Datenbank!)
npm test
npm run deploy   # von Hand veröffentlichen (nutzt die gcloud-Anmeldung), normal macht das die Pipeline
npm run apk      # signierte APK bauen; "npm run apk debug" für den Debug-Build
```

Der APK-Build erwartet JDK 21 in `~/.local/opt/jdk-21` und das Android-SDK in `~/Android/Sdk`
(oder `JAVA_HOME`/`ANDROID_HOME`).

## Pipeline und Updates

Jeder Push auf `main` (außer reinen Markdown-Änderungen) testet, veröffentlicht Web und Regeln und
legt ein GitHub-Release mit signierter APK und `version.json` an. Die App sucht alle 6 Stunden nach
einem neueren Release und installiert es, solange sie nicht offen ist; ab Android 12 ohne Nachfrage.
Dafür muss man ihr einmal erlauben, Apps zu installieren. Ist sie offen, zeigt sie einen Hinweis.

Bei Google meldet sich die Pipeline per Workload Identity Federation an (Dienstkonto
`github-deploy`, nur für `main` dieses Repos). Als GitHub-Secrets liegen nur `ANDROID_KEYSTORE`
(Base64) und `ANDROID_KEYSTORE_PASSWORD`.

## Push-Nachrichten und Rückblick

`.github/workflows/notify.yml` startet tagsüber etwa alle 10 Minuten `server/notify.ts`. Das Skript
vergleicht Läufe und Duelle mit dem letzten Stand (Sammlung `state`) und schickt Neuigkeiten über Firebase
Cloud Messaging an alle Geräte in `devices`, höchstens eine Nachricht je Durchgang. Nachtruhe ist von
22 bis 8 Uhr. Am Monatsersten kommt der Rückblick, am 1.1.2028 die Auswertung.

- Welche Ereignisse es gibt, steht in `src/events.ts`, der Rückblick in `src/recap.ts` (beide mit Tests).
- GitHub startet geplante Jobs oft verspätet; zusammen mit dem stündlichen Health-Connect-Abgleich
  kann eine Nachricht gut eine Stunde nach dem Lauf kommen.
- Die Logs sind öffentlich: im Skript nie Namen oder Laufdaten ausgeben.
- Auf dem iPhone geht Push nur, wenn die PWA auf dem Home-Bildschirm liegt (ab iOS 16.4).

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

Ohne das Gruppenpasswort gibt Firestore nichts heraus, auch nicht an selbstgeschriebene Clients:
Die Regeln vergleichen bei jedem Zugriff, was das Gerät hinterlegt hat, mit dem aktuellen Passwort
in `config/access`. Gruppen- und Admin-Passwort stehen nur dort und werden im Admin-Bereich geändert;
danach müssen alle Geräte das neue eingeben.

Grenzen: Firestore bremst kein Durchprobieren, das Gruppenpasswort muss also lang sein. Bereits
geladene Daten bleiben auf einem ausgesperrten Gerät gespeichert. Innerhalb der Gruppe kann jeder
unter jedem Namen eintragen.
