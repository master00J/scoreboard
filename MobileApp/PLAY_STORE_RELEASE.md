# ArenaCue Control in de Google Play Store

De app staat sinds mei 2026 live als `be.arenacue.control` (versie 1.0.0). Een nieuwe versie is dus een **update** van die app, geen nieuwe app. Pakketnaam en uploadsleutel liggen vast; de sleutel zit in het Expo-account `versility`.

## Een update uitbrengen

1. Verhoog `version` in `app.json` en `package.json`. Het versienummer voor Google (`versionCode`) telt Expo zelf op.
2. Bouw het winkelbestand en download de `.aab`:

   ```bash
   cd MobileApp
   npm run build:aab
   ```

3. Play Console > ArenaCue Control > **Testen en uitbrengen** > **Interne test** > nieuwe release > upload de `.aab` en plak de release-opmerkingen hieronder.
4. Installeer de app via de testlink op een echte telefoon. Verwijder eerst een los geïnstalleerde test-APK: die heeft een andere sleutel, dus Android weigert anders de installatie. Controleer: QR-code scannen, klok, doelpunt, ongedaan maken, scherm wisselen.
5. Werk de winkelvermelding, **Inloggegevens** en **Veiligheid van gegevens** bij (zie hieronder).
6. Promoveer de release van interne test naar **Productie** en dien in voor beoordeling.

## Beelden

Alles staat in `store/`. Opnieuw maken: `node MobileApp/scripts/render-store-images.cjs` vanuit de hoofdmap.

- Schermafdrukken telefoon: `1-wedstrijd.png` tot en met `5-koppelen.png` (1080x1920)
- Brede banner: `banner-1024x500.png`
- App-icoon: `assets/play-store-icon.png` (512x512)

## Winkelteksten

Limieten van Google: korte beschrijving 80 tekens, volledige beschrijving 4000, release-opmerkingen 500.

### nl-NL

**Kort**

```
Bedien je ArenaCue-scorebord en stadionscherm vanaf je telefoon.
```

**Volledig**

```
ArenaCue Control is de afstandsbediening voor ArenaCue, de scorebordsoftware voor sportclubs. Koppel je telefoon met de wedstrijd-pc en bedien het stadionscherm vanaf de zijlijn.

Tijdens de wedstrijd
• Klok starten, stoppen en bijstellen
• Doelpunten met de naam van de speler
• Wissels, kaarten, extra tijd en strafschoppen
• Een vergissing meteen ongedaan maken
• Voetbal, futsal, basketbal, volleybal en hockey

Op het stadionscherm
• Wisselen tussen scorebord, sponsors, rust en eindstand
• Teamintro en spelerintro
• Een mededeling tonen
• Media en afspeellijsten starten

Koppelen
Open "Mobiele app" in ArenaCue op de wedstrijd-pc en scan de QR-code. Op hetzelfde netwerk werkt de app rechtstreeks met de pc. Bedienen via internet kan ook als je club dat heeft ingesteld; voorbereiding, media en mededelingen werken alleen op het clubnetwerk.

Je hebt ArenaCue op een Windows-pc nodig. De app werkt niet los van die software. Meer informatie: https://arenacue.be
```

**Release-opmerkingen**

```
• Verbinden met de wedstrijd-pc via het clubnetwerk werkt weer.
• Nieuwe, duidelijkere indeling: alle wedstrijdacties in één scherm.
• Doelpunten, wissels en kaarten met de naam van de speler.
• Acties ongedaan maken, mededelingen tonen en strafschoppen bedienen.
• Ook in het Engels, Frans, Duits en Italiaans.
```

### en-US

**Kort**

```
Control your ArenaCue scoreboard and stadium screen from your phone.
```

**Volledig**

```
ArenaCue Control is the remote for ArenaCue, the scoreboard software for sports clubs. Pair your phone with the match PC and run the stadium screen from the touchline.

During the match
• Start, stop and adjust the clock
• Goals with the player's name
• Substitutions, cards, added time and penalty shoot-outs
• Undo a mistake right away
• Football, futsal, basketball, volleyball and hockey

On the stadium screen
• Switch between scoreboard, sponsors, half-time and final score
• Team and player introductions
• Show an announcement
• Start media and playlists

Pairing
Open "Mobile app" in ArenaCue on the match PC and scan the QR code. On the same network the app talks directly to the PC. Control over the internet is possible if your club has set it up; preparation, media and announcements work on the club network only.

You need ArenaCue on a Windows PC. The app does not work without that software. More information: https://arenacue.be
```

**Release-opmerkingen**

```
• Connecting to the match PC over the club network works again.
• New, clearer layout: every match action on one screen.
• Goals, substitutions and cards with the player's name.
• Undo actions, show announcements and run penalty shoot-outs.
• Also in Dutch, French, German and Italian.
```

### fr-FR

**Kort**

```
Pilotez votre tableau de score et écran ArenaCue depuis votre téléphone.
```

**Volledig**

```
ArenaCue Control est la télécommande d'ArenaCue, le logiciel de tableau de score pour clubs sportifs. Associez votre téléphone au PC du match et pilotez l'écran du stade depuis le bord du terrain.

Pendant le match
• Démarrer, arrêter et régler le chrono
• Buts avec le nom du joueur
• Remplacements, cartons, temps additionnel et tirs au but
• Annuler une erreur immédiatement
• Football, futsal, basket, volley et hockey

Sur l'écran du stade
• Passer du tableau de score aux sponsors, à la mi-temps ou au score final
• Présentation des équipes et des joueurs
• Afficher une annonce
• Lancer médias et playlists

Association
Ouvrez « App mobile » dans ArenaCue sur le PC du match et scannez le QR code. Sur le même réseau, l'application communique directement avec le PC. Le pilotage par internet est possible si votre club l'a configuré ; la préparation, les médias et les annonces fonctionnent uniquement sur le réseau du club.

ArenaCue sur un PC Windows est nécessaire. L'application ne fonctionne pas sans ce logiciel. Plus d'informations : https://arenacue.be
```

**Release-opmerkingen**

```
• La connexion au PC du match via le réseau du club fonctionne à nouveau.
• Nouvelle présentation plus claire : toutes les actions sur un seul écran.
• Buts, remplacements et cartons avec le nom du joueur.
• Annuler une action, afficher une annonce et gérer les tirs au but.
• Aussi en néerlandais, anglais, allemand et italien.
```

## Inloggegevens (App-toegang)

Kies dat de functies beperkt zijn. Google moet de app kunnen gebruiken, dus geef een code die tijdens de beoordeling werkt: laat een pc met ArenaCue en cloudbediening aanstaan, met een testwedstrijd, en zet de koppelcode (`ACPAIR:…`) in het veld. Zet die code nooit in deze repo en trek ze na de beoordeling weer in.

```
ArenaCue Control is a companion remote for the ArenaCue desktop software (Windows). There is no user account. The app is paired with a PC by scanning a QR code or pasting a pairing code.

To review the app:
1. Open the app. The pairing screen is shown.
2. Paste this code in the field "Of plak de koppelcode" (Or paste the pairing code): <PAIRING CODE>
3. Tap "Gebruik code" (Use code).
4. The match screen opens. You can start the clock, add a goal and switch the stadium screen.

The language can be changed to English at the bottom of the pairing screen. The camera is only used to scan the QR code. Unencrypted HTTP is only used for the user's own PC on the local network; the internet connection always uses HTTPS.
```

## Veiligheid van gegevens

In de winkel staat nu "Geen gegevens verzameld". Dat klopt niet als een club via internet bedient: elke actie gaat dan met het venue-ID naar de ArenaCue-server en blijft daar in `control_commands` staan. "Verzamelen" betekent bij Google: gegevens van het toestel wegsturen. Op het clubnetwerk gaat alles rechtstreeks naar de eigen pc van de club.

| Vraag | Antwoord |
| --- | --- |
| Verzamelt of deelt de app gegevens? | Ja, verzamelt |
| Welke? | App-activiteit > App-interacties |
| Gedeeld met derden? | Nee |
| Tijdelijk verwerkt? | Nee, de server bewaart de opdrachten |
| Verplicht of optioneel? | Optioneel (alleen bij bediening via internet) |
| Doel | App-functionaliteit |
| Versleuteld verzonden? | Nee: internet gebruikt HTTPS, maar het clubnetwerk HTTP |
| Verwijderen aanvragen? | Ja, via info@arenacue.be |

Camerabeelden blijven op het toestel. Er zijn geen advertenties, analyses of advertentie-ID's.

## Overige velden

- Categorie: Sport. Gratis. Geen advertenties. Doelgroep: 18 jaar en ouder.
- Contact: `info@arenacue.be`, website `https://arenacue.be`, privacy `https://arenacue.be/privacy` (staat ook in de app onder Koppeling).
- Rechten: camera (QR-code) en netwerk. Tekenen over andere apps, opslag en microfoon zijn geblokkeerd in `app.json`.
- Google Play vraagt sinds 31 augustus 2026 Android 16 (API 36) voor updates; Expo SDK 54 bouwt daarvoor. Vanaf API 37 heeft de app een aparte toestemming nodig om de pc op het clubnetwerk te bereiken (`ACCESS_LOCAL_NETWORK`).
