---
url: https://support.google.com/googleplay/android-developer/answer/6135870?hl=de-GB
retrieved: 2026-12-29
command: firecrawl scrape https://support.google.com/googleplay/android-developer/answer/6135870?hl=de-GB --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Monatliche Berichte herunterladen und exportieren - Play Console-Hilfe
---
# Monatliche Berichte herunterladen und exportieren

Ab Oktober 2026 aktualisieren wir die Spalte **Gebührenbeschreibung** in den Berichten zu Einnahmen und zur rechnungsbasierten Abrechnung.

Um die [neuen Servicegebührenstrukturen](https://support.google.com/googleplay/android-developer/answer/16954621) zu berücksichtigen, enthält die Spalte **Gebührenbeschreibung** nun die folgenden Werte, sofern zutreffend:

- APPS\_GAMES\_PROGRAM
- APPS\_GAMES\_PROGRAM\_NEW\_INSTALL

Wenn Sie automatisierte Workflows verwenden, die auf exakten Übereinstimmungen für Werte basieren, müssen Sie möglicherweise Änderungen vornehmen. Überprüfen und aktualisieren Sie Ihre Workflows entsprechend.

In der Play Console können Sie monatliche Berichte zu einzelnen Apps herunterladen, um die Leistung Ihrer App besser im Blick behalten und nachvollziehen zu können.

## Berichtsarten

Detaillierte Berichte

Zusammengefasste Berichte

## Berichte herunterladen

1. Öffne die [Play Console](https://play.google.com/apps/publish/).
2. Rufe die Seite **Berichte zu Google Play-Apps** auf ( **Konto verwalten > Berichte zu Google Play-Apps**) und wähle **Rezensionen**, **Statistiken** oder **Finanzen** aus.
3. Gib unter „App auswählen“ den Namen deiner App ein und wähle ihn aus.
4. Wählen Sie das Jahr und den Monat des Berichts aus, den Sie herunterladen möchten.

**Hinweis**: Bei den Angaben in Finanzberichten werden alle Apps in Ihrem Konto berücksichtigt.

## Berichte von Google Cloud Storage herunterladen

Berichte stehen in Google Cloud Storage zur Verfügung. Die Daten werden täglich erfasst und innerhalb von 3 bis 7 Tagen in monatlichen CSV-Dateien veröffentlicht. Berichte werden in einem privaten Google Cloud Storage-Bucket für Ihr Google Play-Entwicklerkonto gespeichert.

Sie können über [Google Cloud Storage](https://cloud.google.com/storage/docs/overview) in Ihrem Browser oder programmgesteuert mithilfe von [gsutil](https://cloud.google.com/storage/docs/gsutil) auf Berichte zugreifen. Auch andere Tools für den programmgesteuerten Zugriff auf Ihren Cloud Storage-Bucket stehen zur Verfügung. Wir empfehlen, Systeme zu entwickeln, die nicht davon abhängen, dass die Exporte zu einem bestimmten Zeitpunkt aktualisiert werden.

**Tipp**: Wenn Sie Ihre Berichte aus Google Cloud Storage in [BigQuery](https://cloud.google.com/bigquery/) importieren möchten, müssen Sie die CSV-Dateien von `UTF-16` in `UTF-8` konvertieren.

### Google Cloud Storage-URI ermitteln

Wenn du den [Google Cloud Storage-URI](https://cloud.google.com/bigquery-transfer/docs/cloud-storage-transfer-overview#google-cloud-storage-uri) kopieren möchtest, klicke auf der Seite **Berichte zu Google Play-Apps** neben der entsprechenden Bereichsüberschrift auf **Cloud Storage-URI kopieren**.

Dein Cloud Storage-URI beginnt mit `pubsite_prod_rev`. Beispiel: `pubsite_prod_rev_01234567890987654321`

Berichte mit einem Befehlszeilentool herunterladen

1. Installieren Sie das Tool [gsutil](https://developers.google.com/storage/docs/gsutil).


   - Authentifizieren Sie Ihr Konto mithilfe eines Kontos mit Zugriff auf die Play Console.
   - Wenn du das gsutil-Tool zum ersten Mal verwendest und in Google Cloud Storage keine anderen Projekte konfiguriert hast, kannst du bei der Einrichtung den Namen deiner App als Projekt-ID eingeben, sobald du dazu aufgefordert wirst.
2. Wenn du deine Berichterstellungs-Bucket-ID ermitteln möchtest, klicke auf der Seite **Berichte zu Google Play-Apps** neben der entsprechenden Bereichsüberschrift auf **Cloud Storage-URI kopieren**.

   - Dein Cloud Storage‑URI beginnt mit `pubsite_prod_rev`. Beispiel: `pubsite_prod_rev_01234567890987654321`
3. Laden Sie mit dem Befehl `gsutil cp` Berichte herunter.

   - Weitere Befehle für den Zugriff auf Ihre Berichte finden Sie in der [Dokumentation zu gsutil](https://cloud.google.com/storage/docs/gsutil).

Berichte werden in Verzeichnissen organisiert, die nach den einzelnen Berichtstypen benannt werden. CSV-Dateinamen enthalten den Berichtstyp, den Paketnamen, den Zeitraum und ggf. die Dimension.

Berichte mit einer Clientbibliothek und einem Dienstkonto herunterladen

### Schritt 1: Dienstkonto erstellen

1. Öffnen Sie die [Google Developers Console](https://console.developers.google.com/).
2. Wenn Sie bereits ein Projekt haben, wählen Sie es über das Drop-down-Menü aus. Falls Sie kein Projekt haben oder ein neues erstellen möchten, klicken Sie auf **Projekt erstellen**.
3. Wählen Sie das Dreistrich-Menü ![Dreistrich-Menü](https://lh3.googleusercontent.com/JHkOmf1W06uPhdD8DgqC3P3H2gbRTSOFgxXxXnflj3SHagt6iIi7Oiky_9zvDk1yzmc=w18) \> **Berechtigungen** \> **Dienstkonten** \> **Dienstkonto erstellen** aus.
4. Folgen Sie der Anleitung auf dem Bildschirm und wählen Sie **Erstellen** aus.
5. Kopieren Sie die aufgeführte E-Mail-Adresse.
   - Beispiel: `accountName@project.iam.gserviceaccount.com`

### Schritt 2: Dienstkonto der Play Console hinzufügen

1. Öffne die [Play Console](https://play.google.com/apps/publish/).
2. Wähle **Nutzer und Berechtigungen** \> **Neue Nutzer einladen** aus.
3. Gib die E-Mail-Adresse ein, die mit deinem Dienstkonto verknüpft ist.
4. Wählen Sie die Berechtigungen auf Grundlage der benötigten Berichtstypen aus.
   - **Hinweis**: Bitte lesen Sie den Artikel [Nutzer von Entwicklerkonten hinzufügen und Berechtigungen verwalten](https://support.google.com/googleplay/android-developer/answer/2528691). Dort erfahren Sie, welche Zugriffsebenen Nutzer haben und welche Rechte sie durch verschiedene Berechtigungen erhalten.
5. Klicken Sie auf **Nutzer hinzufügen**. Ihr Dienstkonto wird Ihrem Konto hinzugefügt.

### Schritt 3: Berichte mit einem API-Aufruf abrufen

1. Installieren Sie die [API‑Clientbibliothek](https://developers.google.com/api-client-library/) für Ihre bevorzugte Programmiersprache.
2. Konfigurieren Sie den Code, der den API-Aufruf durchführt, so, dass er eine `OAuth2`-Server-zu-Server-Authentifizierung nutzt und die Berechtigung für den `OAuth2`-Bereich ( [https://www.googleapis.com/auth/devstorage.read\_only](https://www.googleapis.com/auth/devstorage.read_only)) anfordert.
3. Nutzen Sie authentifizierte API-Aufrufe, um Ihre Berichte abzurufen.

Beispiel (Python)

Hier ein Codebeispiel, wenn Sie zum Abruf von Berichten Python verwendet haben:

`import json`

`from httplib2 import Http`

`from oauth2client.client import SignedJwtAssertionCredentials`

`from apiclient.discovery import build`

`# Ändern Sie diese Variablen entsprechend.`

`client_email = 'your service account here'`

`json_file = 'path_to_json_file_obtained_when_creating_the_service_account'`

`cloud_storage_bucket = 'pubsite_prod_rev_…'`

`report_to_download = ‘earnings/earnings_….zip’`

`private_key = json.loads(open(json_file).read())['private_key']`

`credentials = SignedJwtAssertionCredentials(client_email, private_key,`

`   'https://www.googleapis.com/auth/devstorage.read_only')`

`storage = build('storage', 'v1', http=credentials.authorize(Http()))`

`print storage.objects().get(`

` bucket=cloud_storage_bucket,`

` object=report_to_download).execute()`

## Zugriff auf Google Cloud Storage verwalten

Für Berichte, die in Google Cloud Storage zur Verfügung stehen, werden die gleichen Zugriffsbeschränkungen genutzt, die auch den Datenzugriff in der Play Console steuern. Das bedeutet, dass Kontonutzer mit Zugriff auf Bereiche eines Play Console-Kontos auch auf die entsprechenden Berichte in Google Cloud Storage zugreifen können.

Kontoinhaber können jederzeit [Berechtigungen für einzelne Nutzer verwalten](https://support.google.com/googleplay/android-developer/answer/2528691).

- Für den Zugriff auf Bulk-Berichte muss die Berechtigung „App-Informationen ansehen“ auf „Global“ gesetzt sein.
- Um Finanzberichte herunterladen zu können, muss die Berechtigung „Finanzdaten einsehen“ auf „Global“ gesetzt sein.

## Befehle und Dateiformate für detaillierte Berichte

### Abstürze und ANRs

Seit Mai 2018 können Sie keine detaillierten Berichte mehr zu Abstürzen und ANRs herunterladen.

### Rezensionen

Rezensionen

### Befehl

`gs://[developer_bucket_id]/reviews/reviews_[package_name]_YYYYMM.csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Paketname | String | NEIN | `com.company.app` |
| Code der App-Version | Ganzzahl | JA | Nur APKs im Produktions-Track |
| Name der App-Version | String | JA |  |
| Sprache des Rezensenten | String, ISO 639-1 (Kennung mit zwei Buchstaben) | JA | `de` |
| Gerät | String | JA | `hammerhead` |
| Datum und Uhrzeit der Rezensionsübermittlung | ISO\_8601 mit Zeitangabe, Zeitzone UTC | NEIN | `2014-06-19T19:12:32Z` |
| Millisekunden seit der UNIX-Epoche der Rezensionsübermittlung | Ganzzahl, Millisekunden seit Epoche | NEIN |  |
| Datum und Uhrzeit der letzten Aktualisierung der Rezension | ISO\_8601 mit Zeitangabe, Zeitzone UTC | JA | `2014-06-19T19:12:32Z` |
| Millisekunden seit der UNIX-Epoche der letzten Aktualisierung der Rezension | Ganzzahl, Millisekunden seit Epoche | JA |  |
| Bewertung | Ganzzahl zwischen 1 und 5 | NEIN |  |
| Titel der Rezension | String, in der Sprache des Rezensenten (Zeilenumbrüche entfernt) | JA |  |
| Text der Rezension | String, in der Sprache des Rezensenten (Zeilenumbrüche entfernt) | JA |  |
| Datum und Uhrzeit der Antwort des Entwicklers | ISO\_8601 mit Zeitangabe, Zeitzone UTC | JA | `2014-06-19T19:12:32Z` |
| Millisekunden seit der UNIX-Epoche der Antwort des Entwicklers | Ganzzahl, Millisekunden seit Epoche | JA |  |
| Text der Antwort des Entwicklers | String (Zeilenumbrüche entfernt und Leerzeichen komprimiert) | JA |  |
| Rezensionslink | String | JA | `https://play.google.com/apps/publish/?dev_acc=<...>#ReviewPlace:id=<..>` |

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/reviews/reviews_com.example.app_2014* /your/local/directory`

### Finanzberichte

Geschätzte Verkäufe

Wir empfehlen, dass Sie sich im Hinblick auf Ihre automatisierten Berichte nicht auf die Anzahl der Spalten in den CSV-Dateien verlassen.

### Info

Im Bericht über geschätzte Verkäufe finden Sie relativ zeitnah Informationen über Apps, In-App-Produkte oder Aboverkäufe. Dieser Bericht enthält die von den Käufern bezahlten Beträge. Die aufgeführten Gesamtsummen enthalten keine Steuern oder Google-Gebühren.

Sie können diesen Bericht für Analysen oder Trendanalysen verwenden, für die Buchhaltung ist er hingegen nicht geeignet. Verwenden Sie für diesen Zweck stattdessen die [Abrechnungen](https://support.google.com/googleplay/android-developer/answer/6135870#earnings).

Zwischen diesem Bericht und den Abrechnungen können aus mehreren Gründen Unterschiede auftreten. Zum Beispiel werden im Bericht über geschätzte Verkäufe keine einbehaltenen Steuern oder Rückbuchungen berücksichtigt. In diesem Bericht sind die Beträge aufgeführt, die von den Käufern in ihrer Landeswährung bezahlt wurden. Er enthält keine umgerechneten Beträge in der Währung Ihrer Auszahlungen.

Hinweis: Sie können auch über die [Orders API](https://developers.google.com/android-publisher/api-ref/rest/v3/orders) auf die Bestellinformationen zugreifen.

### Befehl

`gs://[developer_bucket_id]/sales/salesreport_YYYYMM.zip`

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/sales/salesreport_2014* /your/local/directory`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Bestellnummer | String | Nein | `GPA.1234-1234-1234-12345`<br>Die letzte Ziffer der Bestell-IDs für Abos gibt die Anzahl der Verlängerungen an. Die erste Verlängerung lautet beispielsweise `GPA.1234-1234-1234-12345..0`, die zweite `GPA.1234-1234-1234-12345..1` usw. |
| Datum der Rechnung | String | Nein | `2016-11-30`<br>Das Datum dieser Bestellung im Format JJJJ-MM-TT basierend auf der koordinierten Weltzeit UTC |
| Zeitstempel der Rechnung | Ganzzahl | Nein | `1480507200`<br>Der [UNIX-Zeitstempel](https://wikipedia.org/wiki/Unix_time) für das Datum, an dem die Bestellung dem Nutzer in Rechnung gestellt wurde. Gemessen in Sekunden seit der UNIX-Epoche. |
| Status der Transaktion | String | Nein | `charged, refund, partial refund` usw.<br>Wenn Sie eine Bestellung vollständig erstatten, nachdem Sie eine teilweise Erstattung ausgestellt haben,<br>- erscheint die teilweise Rückerstattung in einer separaten Zeile,<br>- erscheint in der Zeile für die volle Rückerstattung der ausstehende Betrag. |
| Gerätemodell | String | Nein | `mako` usw.<br>Das Android-Gerätemodell, das für den Kauf verwendet wurde. Bei Abobestellungen bezieht sich dies auf das Gerät, das für den ursprünglichen Kauf verwendet wurde. |
| Produkttitel | String | Nein | `coins, monthly subscription` usw.<br>Der vom Entwickler angegebene Name des Produkts. Er wird in der Sprache des Käufers angezeigt. |
| Paket‑ID | String | Nein | `com.example.app`<br>Der Paketname der App, in der das Produkt verkauft wurde |
| Produkttyp | String | Nein | `Subscription, One-time product, Paid app`<br>Wird verwendet, um den Typ des verkauften Produkts zu identifizieren. |
| SKU-ID | String | Nein | `treasure_chest_for_new_users`<br>Die vom Entwickler angegebene eindeutige ID des Produkts |
| Verkaufswährung | String | Nein | `USD, EUR, THB` usw. |
| Artikelpreis | Ganzzahl | Nein | `12,345.67`<br>Der Preis wird in der lokalen Währung des Käufers angezeigt. Als Tausendertrennzeichen wird „,“ verwendet. |
| Erhobene Steuern | Ganzzahl | Ja | `12,345.67`<br>Der Betrag wird in der lokalen Währung des Käufers angezeigt. Als Tausendertrennzeichen wird „,“ verwendet. |
| Rechnungsbetrag | Ganzzahl | Nein | `12,345.67`<br>Der Betrag wird in der lokalen Währung des Käufers angezeigt. Das ist die Summe aus dem Artikelpreis und den erhobenen Steuern. Als Tausendertrennzeichen wird „,“ verwendet. |
| Wohnsitz des Käufers: Stadt | String | Ja | `Boston, Toronto` usw.<br>Das Feld wird nur für Verkäufe ausgefüllt, für die Sie der zuständige Merchant of Record (Vertragspartner) sind. |
| Wohnsitz des Käufers: Bundesstaat | String | Ja | `MA, ON` usw. |
| Postleitzahl des Käufers | String | Ja | `02140, M5B 1L6` usw.<br>Das Feld wird nur für Verkäufe ausgefüllt, für die Sie der zuständige Merchant of Record (Vertragspartner) sind. |
| Wohnsitz des Käufers: Land | String | Nein | `US, CA` usw. |
| ID für Basis-Abo oder Kaufoption | String | Ja | `weekly`<br>Die Basis-Abo-ID des Abos. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/12154973#overview_base_plan)<br>Die ID der Kaufoption des Einmalkaufprodukts. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| Angebots-ID | String | Ja | `spring-offer`<br>Die Angebots-ID des Abos. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/12154973#overview_offer)<br>Die Angebots-ID des Einmalkaufprodukts. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| Gruppen-ID | Ganzzahl | Ja | `1234567891234567890`<br>Eine eindeutige ID wird bei der Erstellung einer Entwicklerkontogruppe vergeben. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Berechtigte erste Million USD | String | Ja | `Yes,``Nein`<br>Wird nur ausgefüllt, wenn eine Entwicklerkontogruppe eingerichtet wird. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Promotion-ID | String | Ja | `PP.C2fy7Ns0/+e2w, PP.P2fy7Ns0/+e2w, Points used only`<br> Das Feld wird nur für Verkäufe im Zusammenhang mit Play Points ausgefüllt. Mit den Präfixen „PP.C“ und „PP.P“ werden Bestellungen mit Gutscheinen bzw. In-App-Produkt-Aktionen definiert. Bestellungen, bei denen Play-Punkte direkt ausgegeben wurden, werden ebenfalls angezeigt. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10366692) |
| Gutscheinwert | Ganzzahl | Ja | `3.00`<br>Der Preis wird in der Landeswährung des Käufers angezeigt. Als Tausendertrennzeichen wird „,“ verwendet. Das Feld wird nur für Verkäufe im Zusammenhang mit Play Points-Gutscheinen ausgefüllt. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10366692) |
| Rabatt | Ganzzahl | Ja | `45, 55, 70`<br>Der Rabatt in % gibt an, wie viel der Nutzer durch das Einlösen von Play Points spart – im Vergleich dazu, wenn er den Artikel mit Geld bezahlen würde. Das Feld wird nur für Verkäufe im Zusammenhang mit Play Points ausgefüllt. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10366692) |
| ID der ausgewählten Produkte | Ganzzahl | Ja | `1234567891234567890`<br>Eine eindeutige ID wird bei der Erstellung eines ausgewählten Produkts vergeben. [Weitere Informationen](https://support.google.com/googleplay/android-developer/topic/12932623) |
| Preistest-ID | String | Ja | `5697329857888256(Variant B)`<br>Preistest-ID und Testverzweigung |
| Vertriebskanal | String | Ja | `In-app`, `PC emulator`, `Native PC`, `Play store`, `Outside Play store`<br>Gibt an, woher die Transaktion stammt. Für wiederkehrende Abos wird dieses Feld leer gelassen. |

Abrechnung

In der Spalte **Rechnungs-ID** deiner rechnungsbasierten Abrechnungsberichte wird bei Transaktionen vom Typ **Google-Gebühr** die Rechnungs-ID der Servicegebühr und bei Transaktionen vom Typ **Steuer** die Rechnungs-ID der Steuerrechnung präzise ausgewiesen. Bei Transaktionen vom Typ **Nutzergebühr** bleibt die Spalte „Rechnungs-ID“ hingegen leer. So wird sichergestellt, dass deine Berichte genau mit den tatsächlichen PDF-Rechnungen übereinstimmen, die du für den Finanzabgleich erhalten hast.

Wir empfehlen, dich im Hinblick auf deine automatisierten Berichte nicht auf die Anzahl der Spalten in den CSV-Dateien zu verlassen.

### Info

Anhand der Abrechnungen können Sie Ihre Auszahlungen und Transaktionen nachvollziehen. Jede Position in den Abrechnungen steht für einen Transaktionstyp, z. B. wenn Sie Kundinnen oder Kunden einen Betrag in Rechnung stellen oder Google eine Gebühr zahlen. Außerdem sind die ursprünglichen und die umgerechneten Beträge angegeben.

Abrechnungen enthalten die Transaktionen des Vormonats. [Die Auszahlungen](https://support.google.com/paymentscenter/answer/7159355) erhalten Sie erst mehrere Wochen nach Verfügbarkeit der Abrechnungen.

Die Abrechnung wird einmal im Monat erstellt und ist in der Regel am 5. des Folgemonats verfügbar. Gelegentlich passt Google Ihre Abrechnung an, um Fehlkalkulationen zu korrigieren. In diesem Fall setzen wir uns mit Ihnen in Verbindung, um Sie über das Problem zu informieren, und erstellen für Ihre Unterlagen eine zusätzliche Abrechnungsdatei, die nur die angepassten Transaktionen enthält.

**Hinweise:**

- Google-Gebühren sind jetzt für alle Transaktionen sichtbar, unabhängig davon, ob Google der Merchant of Record (Vertragspartner) für die verkauften Produkte ist.
- Rückbuchungsbeträge umfassen den Kaufpreis abzüglich der Google Play-Servicegebühr. Diese werden auf Bestellebene angezeigt und erscheinen im Abrechnungszeitraum der Abrechnung des Folgemonats.
- Rückbuchungsgebühren umfassen die entsprechenden Rückbuchungsgebühren, die von Finanzinstituten berechnet werden. Sie werden als aggregierte monatliche Gesamtsumme für alle Bestellungen angezeigt, nachdem alle Rückbuchungseinwände geklärt sind.
- Für Transaktionen wird jeden Monat eine einzelne Datei für die Abrechnung erstellt.
- Die [taiwanesische Quellensteuer](https://support.google.com/googleplay/android-developer/answer/9384608#taiwan) wird im Monat, bevor sie erklärt wird, ausgezahlt.

### Befehl

`gs://[developer_bucket_id]/earnings/earnings_YYYYMM.zip`

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/earnings/earnings_2014* /your/local/directory`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Beschreibung | String | Nein | `GPA.1234-1234-1234-12345`<br>Die letzte Ziffer der Bestell‑IDs für Abos gibt die Anzahl der Verlängerungen an. Die erste Verlängerung lautet beispielsweise `GPA.1234-1234-1234-12345..0`, die zweite `GPA.1234-1234-1234-12345..1` usw. |
| Transaktionsdatum | String | Nein | `Nov 30, 2016`<br>Das Datum dieser Bestellung im Format MMM TT, JJJJ basierend auf der pazifischen Zeitzone. Beachten Sie, dass der Zeitstempel der Transaktion möglicherweise den Folgemonat zeigt, da Berichte anhand des Zeitstempels der Ausstellung generiert werden. |
| Zeitpunkt der Transaktion | String | Nein | `12:00:00 PM PDT` |
| Steuerart | String | Ja | `Third-party tax`<br>Bei nicht steuerpflichtigen Produkten bleibt das Feld leer. |
| Transaktionstyp | String | Nein | `Charge, Google fee, Tax, Charge refund, Google fee refund, Charge rebill, Tax rebill, Google fee rebill, Adjustment.` |
| Art der Erstattung | String | Ja | `Full, Partial`<br>Erstattungen, bei denen Käufer\*innen der gesamte Betrag erstattet wurde, werden als „Full“ gekennzeichnet.Erstattungen, bei denen Käufer\*innen der Betrag teilweise erstattet wurde, werden als „Partial“ gekennzeichnet. |
| Produkttitel | String | Nein | `coins, monthly subscription` usw.<br>Der von Entwickler\*innen angegebene Name des Produkts. Er wird in der Sprache der Käuferin bzw. des Käufers angezeigt. |
| Paket‑ID | String | Nein | `com.example.app`<br>Der Paketname der App, in der das Produkt verkauft wurde |
| Produkttyp | String | Nein | `Subscription, One-time product, Paid app`<br>Wird verwendet, um den Typ des verkauften Produkts zu identifizieren. |
| SKU-ID | String | Nein | `treasure_chest_for_new_users`<br>Die von Entwickler\*innen angegebene eindeutige ID des Produkts |
| Hardware | String | Nein | `mako` usw.<br>Das Android-Gerätemodell, das für den Kauf verwendet wurde. Bei Abobestellungen bezieht sich dies auf das Modell, das für den ursprünglichen Kauf verwendet wurde. |
| Land des Käufers | String | Nein | `US, CA` usw. |
| Bundesstaat/-land des Käufers | String | Ja | `MA, ON` usw. |
| Postleitzahl des Käufers | String | Ja | `02140, M5B 1L6` usw. |
| Währung des Käufers | String | Nein | `USD, EUR, THB` usw. |
| Betrag (Währung des Käufers) | Ganzzahl | Nein | `12345.67`<br>Der Gesamtbetrag für diese Rechnungsposition vor der Währungsumrechnung |
| Umrechnungskurs für die Währung | Ganzzahl | Nein | `0.56789`<br>Der Wechselkurs, der beim Umrechnen der Kaufbeträge in die Auszahlungsbeträge in der Währung der Händlerin bzw. des Händlers verwendet wurde |
| Währung des Händlers | String | Nein | `USD, EUR, THB` usw.<br>Die Währung, in die die Bestellung umgerechnet wurde. Das ist die lokale Währung für Ihre Auszahlungen. |
| Betrag (Währung des Händlers) | Ganzzahl | Nein | `12345.67`<br>Der Gesamtbetrag für diese Rechnungsposition nach der Währungsumrechnung |
| ID für Basis-Abo oder Kaufoption | String | Ja | `weekly`<br>Die Basis-Abo-ID des Abos. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/12154973#overview_base_plan)<br>Die ID der Kaufoption des Einmalkaufprodukts. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| Angebots-ID | String | Ja | `spring-offer`<br>Die Angebots-ID des Abos. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/12154973#overview_offer)<br>Die Angebots-ID des Einmalkaufprodukts. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/16430488#otp_offers) |
| Gruppen-ID | Ganzzahl | Ja | `1234567891234567890`<br>Eine eindeutige ID wird bei der Erstellung einer Entwicklerkontogruppe vergeben. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Berechtigte erste Million USD | String | Ja | `Yes,``No`<br>Wird nur ausgefüllt, wenn eine Entwicklerkontogruppe eingerichtet wird. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Servicegebühr % | Ganzzahl | Ja | `15, 20, 25, 30` |
| Gebührenbeschreibung | String | Ja | `SUBSCRIPTIONS, NEW_INSTALL, EXTERNAL_WEB_LINK`<br>Details für die Berechnung der Servicegebühr von Google. <br>**Hinweis:** Die Werte hängen von den neuen Servicegebührenstrukturen ab, die nach und nach in den einzelnen Regionen eingeführt werden. |
| Promotion-ID | String | Ja | `PP.C_x0a08trvC1, PP.PdYfn342Ox10, pass-QbTfn350O810. Used by Points and Pass`<br>Das Feld wird nur für Verkäufe im Zusammenhang mit [Play Points](https://support.google.com/googleplay/android-developer/answer/10366692) und Play Pass ausgefüllt.<br>Mit den Präfixen „PP.C“ und „PP.P“ werden Bestellungen mit Play Points-Gutscheinen bzw. In-App-Produkt-Aktionen definiert. Bestellungen, bei denen Play-Punkte direkt ausgegeben wurden, werden ebenfalls angezeigt. Mit dem Präfix „pass“ werden Bestellungen definiert, für die Nutzerinnen und Nutzer Gutscheine eingelöst haben, die im Rahmen ihres Google Play Pass-Abos ausgestellt wurden. |
| Vertriebskanal | String | Ja | `In-app`, `PC emulator`, `Native PC`, `Play store`, `Outside Play store`<br>Gibt an, woher die Transaktion stammt. Für wiederkehrende Abos wird dieses Feld leer gelassen. |

Rechnungsstellung

In der Spalte **Rechnungs-ID** deiner rechnungsbasierten Abrechnungsberichte wird bei Transaktionen vom Typ **Google-Gebühr** die Rechnungs-ID der Servicegebühr und bei Transaktionen vom Typ **Steuer** die Rechnungs-ID der Steuerrechnung präzise ausgewiesen. Bei Transaktionen vom Typ **Nutzergebühr** bleibt die Spalte „Rechnungs-ID“ hingegen leer. So wird sichergestellt, dass deine Berichte genau mit den tatsächlichen PDF-Rechnungen übereinstimmen, die du für den Finanzabgleich erhalten hast.

Wir empfehlen, dich im Hinblick auf deine automatisierten Berichte nicht auf die Anzahl der Spalten in den CSV-Dateien zu verlassen.

### Info

Wenn Sie an einem Programm zur [alternativen Abrechnung](https://support.google.com/googleplay/android-developer/answer/14245100) oder für [externe Angebote](https://support.google.com/googleplay/android-developer/answer/14372887) teilnehmen und Transaktionen an Google Play gemeldet haben, können Sie den Bericht zur Rechnungsstellung verwenden, um Ihre Transaktionen und die Ihnen in Rechnung gestellten Google-Servicegebühren nachzuvollziehen.

Der Bericht zur Rechnungsstellung enthält Transaktionen aus dem Vormonat in einer einzelnen CSV‑Datei. Er bietet eine Aufschlüsselung der Nutzergebühr, der Google-Servicegebühr und gegebenenfalls des Steuerbetrags pro Transaktion. Informationen wie der Prozentsatz der Servicegebühr und der Wechselkurs geben Aufschluss darüber, wie der Betrag der Servicegebühren in der Rechnung zustande kommt.

**Hinweis**:

- Der Bericht zur Rechnungsstellung wird einmal im Monat erstellt und ist in der Regel am Fünften des Folgemonats verfügbar.
- Positionen mit Google-Gebühren oder Steuern, die nach der Rundung in der Abrechnungswährung null ergeben, werden nicht in den Bericht aufgenommen.

### Befehl

`gsutil cp -r gs://[developer_bucket_id]/invoice_billing_reports/invoice_billing_report_YYYYMM.zip /your/local/directory`

**Beispiel**

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2024 unter der Berichts-Bucket‑ID `pubsite_prod_rev_0123456789` erstellt wurden, würde der Befehl so lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/invoice_billing_reports/invoice_billing_report_2024* /your/local/directory`

### Dateiformat

Das Datum der Transaktion basierend auf der pazifischen Zeitzone

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Rechnungs‑ID | String | Nein | `1234567890`<br>ID, die mit der Nummer auf Ihrer Rechnung übereinstimmt |
| Programm | String | Ja | `User Choice Billing, Alternative Billing Only, External Offers`<br>Nur für Positionen mit Google-Gebühren festgelegt |
| ID für externe Transaktion | String | Nein | `com.example.app:1a2b3c4e5f` |
| Transaktionsdatum | String | Nein | `July 1, 2024`<br>Das Datum der Transaktion basierend auf der pazifischen Zeitzone |
| Zeitstempel für Transaktion | Ganzzahl | Nein | `1719849600`<br>UNIX‑Zeitstempel der Transaktion, gemessen in Sekunden seit Epoche |
| Transaktionstyp | String | Nein | `User charge, Google fee, Tax, User charge refund, Google fee refund, Tax refund, User charge partial refund, Google fee partial refund, Tax partial refund` |
| Steuerart | String | Ja | `VAT / GST`<br>Nur für Steuerpositionen festgelegt |
| SKU‑Typ | String | Nein | `In-app product, Subscription` |
| Paket‑ID | String | Nein | `com.example.app`<br>Der Paketname der App, in der das Produkt verkauft wurde |
| Verkaufsland | String | Nein | `US, KR, and so on.` |
| Artikelpreis ohne Steuern (Verkaufswährung) | Dezimalzahl | Ja | `12.34`<br>Preis des Produkts in Verkaufswährung ohne Steuern; nur für Positionen mit Nutzergebühr festgelegt |
| Verkaufswährung | String | Nein | `USD, KRW, and so on.`<br>Landeswährung des Käufers |
| Fälliger Betrag (Verkaufswährung) | Dezimalzahl | Ja | `1.23 or -1.23`<br>Fälliger Betrag in Verkaufswährung. Nur für Positionen mit Google-Gebühren und Steuern festgelegt. Positiv für den berechneten Betrag und negativ für Erstattungsbeträge oder Beträge teilweiser Erstattungen. |
| Wechselkurs | Dezimalzahl | Nein | `1.076`<br>Der beim Umrechnen des fälligen Betrags aus der Verkaufswährung in die Abrechnungswährung verwendete Wechselkurs |
| Abrechnungswährung | String | Nein | `USD, EUR, and so on.` |
| Fälliger Betrag (Abrechnungswährung) | Dezimalzahl | Ja | `1.32`<br>Fälliger Betrag in Abrechnungswährung. Nur für Positionen mit Google-Gebühren und Steuern festgelegt. Positiv für den berechneten Betrag und negativ für Erstattungsbeträge oder Beträge teilweiser Erstattungen. |
| Gruppen‑ID | Ganzzahl | Ja | `1234567891234567890`<br>Eine eindeutige ID wird bei der Erstellung einer Entwicklerkontogruppe vergeben. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Berechtigte erste Million USD | String | Ja | `Yes, No`<br>Wird nur ausgefüllt, wenn eine Entwicklerkontogruppe eingerichtet wird. [Weitere Informationen](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Servicegebühr % | Ganzzahl | Ja | `10, 11, 15, 20, 25, 26 usw.` |
| Gebührenbeschreibung | String | Ja | `SUBSCRIPTIONS, MEDIA_PARTNERSHIPS, NEW_INSTALL, EXTERNAL_WEB_LINK` usw.<br>Details für die Berechnung der Servicegebühr von Google.<br>**Hinweis:** Die Werte hängen davon ab, ob die neuen Servicegebührenstrukturen in der jeweiligen Region eingeführt werden. |

Südkoreanischer Play-Bericht über die Finanzierung per Guthaben

### Info

Sie sind dazu verpflichtet, auf Anfrage von App‑Käufern Belege für kostenpflichtige Apps oder In‑App-Produkte auszustellen, die mit Google Play-Geschenkkarten in koreanischen Won (KRW) erworben wurden, wenn Sie sich freiwillig zum Ausstellen von Belegen bereit erklärt haben oder dies als Händler in Südkorea nach geltenden Regeln und Bestimmungen tun müssen.

Im koreanischen Play-Bericht über die Finanzierung per Guthaben finden Sie alle Verkäufe in koreanischen Won, die vollständig oder teilweise über Google Play-Guthaben finanziert wurden. Sie können diesen Bericht verwenden, um Nutzern Zahlungsbelege zu senden.

**Hinweis:** Nutzer können das Google Play-Guthaben aus mehreren Quellen auffüllen und zum Beispiel auch Startguthaben von Google oder seinen Partnern hinzufügen. Bevor du einen Beleg ausstellst, solltest du unbedingt überprüfen, ob die Nutzerin oder der Nutzer das Guthaben mit einem Barwert aufgefüllt hat, z. B. mit einer Geschenkkarte.

### Befehl

`gs://[developer_bucket_id]/play_balance_krw/play_balance_krw_YYYYMM.zip`

**Beispiel**

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2018 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl so lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/play_balance_krw/play_balance_krw_2018* /your/local/directory`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Bestellnummer | Ganzzahl | Nein | `GPA.1234-1234-1234-12345`<br>Die letzte Ziffer der Bestell-IDs für Abos gibt die Anzahl der Verlängerungen an. Die erste Verlängerung lautet beispielsweise `GPA.1234-1234-1234-12345..0`, die zweite `GPA.1234-1234-1234-12345..1` usw. |
| Datum der Rechnung | String | Nein | `2016-11-30`<br>Datum dieser Bestellung basierend auf der Zeitzone UTC (im Format JJJJ-MM-TT). |
| Status der Transaktion | String | Nein | `In Rechnung gestellt, Erstattung usw.` |
| Per Play-Guthaben gezahlter Betrag | String | Nein | `12,345.67`<br>Betrag der Transaktion |
| Währung des Play-Guthabens | String | Nein | `KRW`<br> In koreanischen Play-Berichten über die Finanzierung per Guthaben werden immer koreanische Won (KRW) verwendet. |
| Zeitstempel der Rechnung | Ganzzahl | Nein | `1480507200`<br>Der UNIX-Zeitstempel für das Datum, an dem die Bestellung dem Nutzer in Rechnung gestellt wurde. Gemessen in Sekunden seit der UNIX-Epoche. |

### Abos

Antworten aus der Kündigungsumfrage

### Befehl

`gs://[developer_bucket_id]/subscriptions/cancellations/freeform_[package_name].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Datum der Stornierung | String | Nein | `2016-11-30` |
| SKU-ID | String | Ja | `treasure_chest_for_new_users`<br> Die vom Entwickler angegebene eindeutige ID des Produkts |
| Land | String | Nein | `US, CA, etc.` |
| Antwort | String | Nein |  |

## Befehle und Dateiformate für zusammengefasste Berichte

### Statistiken

Installationen

### Befehl

`gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiel** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | `2014-06-19` |
| Paketname | String | NEIN | `com.my.app` |
| Gerät oder eine andere unterstützte Dimension | String | JA | `hammerhead` |
| Aktuelle Installationen auf Geräten | Ganzzahl | NEIN |  |
| Installationen auf aktiven Geräten | Ganzzahl | NEIN |  |
| Tägliche Installationen auf Geräten | Ganzzahl | NEIN |  |
| Tägliche Deinstallationen auf Geräten | Ganzzahl | NEIN |  |
| Tägliche Upgrades auf Geräten | Ganzzahl | NEIN |  |
| Aktuelle Installationen durch Nutzer | Ganzzahl | NEIN |  |
| Installationen durch Nutzer insgesamt | Ganzzahl | NEIN |  |
| Tägliche Installationen durch Nutzer | Ganzzahl | NEIN |  |
| Tägliche Deinstallationen durch Nutzer | Ganzzahl | NEIN |  |

### Unterstützte Dimensionen

| **Dimension** | **Dateiname** |
| --- | --- |
| Code der App-Version | `..._app_version.csv` |
| Mobilfunkanbieter | `..._carrier.csv` |
| Land | `..._country.csv` |
| Gerät | `..._device.csv` |
| Sprache | `..._language.csv` |
| Version des Android-Betriebssystems | `..._os_version.csv` |

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/installs/installs_com.example.app_2014* /your/local/directory`

Abstürze

**Hinweis**: Seit Januar 2018 enthalten Exporte Daten aus der [neuen Datenquelle](https://support.google.com/googleplay/android-developer/answer/6083203#crashes_new) und stimmen mit den Informationen auf der Seite **Statistiken** Ihrer App überein. Exporte vor Januar 2018 sind nur für Daten verfügbar, die aus der [vorherigen Datenquelle](https://support.google.com/googleplay/android-developer/answer/6083203#crashes_previous) abgerufen werden.

### Befehl

`gs://[developer_bucket_id]/stats/crashes/crashes_[package_name]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiel** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | `2014-06-19` |
| Paketname | String | NEIN | `com.my.app` |
| Gerät oder eine andere unterstützte Dimension | String | JA | `hammerhead` |
| Tägliche Abstürze | Ganzzahl | NEIN |  |
| Tägliche ANRs | Ganzzahl | NEIN |  |

### Unterstützte Dimensionen

| **Dimension** | **Dateiname** |
| --- | --- |
| Code der App-Version | `..._app_version.csv` |
| Gerät | `..._device.csv` |
| Version des Android-Betriebssystems | `..._os_version.csv` |

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/crashes/crashes_com.example.app_2014* /your/local/directory`

Bewertungen

### Befehl

`gs://[developer_bucket_id]/stats/ratings/ratings_[package_name]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiel** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | `2014-06-19` |
| Paketname | String | NEIN | `com.my.app` |
| Gerät oder eine andere unterstützte Dimension | String | JA | `hammerhead` |
| Durchschnittliche Bewertung pro Tag | %.2f | JA |  |
| Durchschnittliche Bewertung insgesamt | %.2f | Ja | `4.16` |

### Unterstützte Dimensionen

| **Dimension** | **Dateiname** |
| --- | --- |
| Code der App-Version | `..._app_version.csv` |
| Mobilfunkanbieter | `..._carrier.csv` |
| Land | `..._country.csv` |
| Gerät | `..._device.csv` |
| Sprache | `..._language.csv` |
| Version des Android-Betriebssystems | `..._os_version.csv` |

### Beispiel

Wenn Sie beispielsweise alle Berichte herunterladen möchten, die im Jahr 2014 unter der Berichts-Bucket-ID `pubsite_prod_rev_0123456789` für Ihre App mit dem Paketnamen „com.example.app“ erstellt wurden, würde der Befehl folgendermaßen lauten:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/ratings/ratings_com.example.app_2014* /your/local/directory`

Abos

### Befehl

`gs://[developer_bucket_id]/financial-stats/subscriptions/subscriptions_[package_name]_[product_id]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | `2022-01-01`<br>Datum dieser Bestellung basierend auf der Zeitzone UTC (im Format JJJJ-MM-TT). |
| Paketname | String | NEIN | `com.example.app` |
| Produkt-ID | String | NEIN | `Premium-Zugang` |
| Land | String | NEIN | `US, CA usw.` |
| Neue Abos | Nummer | NEIN | `1234` |
| Gekündigte Abos | Nummer | NEIN | `1234` |
| Aktive Abos | Nummer | NEIN | `1234` |
| Basis-Abo-ID | String | NEIN | `weekly` |
| Angebots-ID | String | NEIN | `spring-offer` |

**Hinweis:** Weitere Informationen zu neuen, gekündigten und aktiven Abos erhalten Sie im Hilfeartikel [Umsatz- und Käuferdaten Ihrer App prüfen](https://support.google.com/googleplay/android-developer/answer/6056620#revenue).

### Unterstützte Dimensionen

| **Dimension** | **Dateiname** |
| --- | --- |
| Land | `..._country.csv` |

### Statistiken zur Nutzergewinnung

Über die Berichte zu Käufern und Personen, die die App installiert und bisher nicht deinstalliert haben, haben Sie programmatischen Zugriff auf Daten aus dem [alten Akquisitionsbericht](https://support.google.com/googleplay/android-developer/answer/6263332). Dieser Export wurde durch einen [neuen programmatischen Export](https://support.google.com/googleplay/android-developer/answer/6135870#retained_installers_new_export) ersetzt, der Daten für die **[Store-Analyse](https://play.google.com/console/developers/app/reporting/acquisition/overview)** und **[Conversion-Analyse](https://play.google.com/console/developers/app/reporting/acquisition/details)** in der Play Console enthält. Er ist seit März 2021 verfügbar.

Die alten Berichte wurden im Oktober 2021 entfernt.

Unter [Wie lade ich Akquisitionsdaten herunter?](https://support.google.com/googleplay/android-developer/answer/9859173#acquisition_data) erhalten Sie weitere Informationen.

**Hinweis**: Der Abonnentenbericht wird seit November 2019 nicht mehr unterstützt. Weitere Informationen zu Nutzergewinnung und -messwerten erhalten Sie [in diesem Artikel](https://support.google.com/googleplay/android-developer/answer/6263332).

„Personen, die die App installiert und bisher nicht deinstalliert haben“ (alter Export – verfügbar bis August 2021)

### Befehl

`gs://[developer_bucket_id]/acquisition/retained_installers/retained_installers_[package_name]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | Datum, an dem der Nutzer Ihren Store-Eintrag aufgerufen hat<br>**Hinweis**: Wenn Sie über mehrere Tage hinweg einzelne Besucher des Store-Eintrags hinzufügen, ist die Anzahl der Besucher höher als in den Ansichten der wöchentlichen oder monatlichen Kohorte. In den Ansichten der wöchentlichen und monatlichen Kohorte wird jeder Besucher nur einmal gezählt, auch wenn der Eintrag von einem Besucher mehrmals aufgerufen wurde. |
| Akquisitionskanal | String | JA | `Organisch, Google Ads, mit UTM getaggt`<br>Für die Dimension „Akquisitionskanal“ vorhanden<br>**Hinweis**: Der Kanal „Play Store (organisch)“ ist die Summe aus „(Organische) Suche im Play Store“ und „(Organisches) Stöbern im Play Store“. Um zu vermeiden, dass Besucher in diesem Bericht doppelt gezählt werden, ignorieren Sie entweder die gesamte Zeile „Play Store (organisch)“ oder sowohl die Zeile zur Suche als auch die zum Stöbern. |
| Land | String | JA | Für die Dimensionen „Land“ und „Land (Zugriffe vom Play Store)“ vorhanden |
| UTM-Quelle/-Kampagne | String | JA | Für die Dimension „Analysierte Kanäle (UTM)“ vorhanden |
| Suchbegriff | String | JA | `Beispiel: „Games“`<br>Für die Dimension „(Organische) Suche im Play Store“ vorhanden |
| Besucher des Store-Eintrags | Ganzzahl | NEIN |  |
| Personen, die die App installiert haben | Ganzzahl | NEIN |  |
| Conversion-Rate von Besuchern zu Personen, die die App installiert haben | Dezimalzahl | NEIN |  |
| Benchmark für den Medianwert der Conversion-Rate von Besuchern zu Personen, die die App installiert haben | Dezimalzahl | JA | Wird ab August 2019 nicht angegeben. Eine aktualisierte Reihe von Benchmarks mit einer neuen Berechnung ist auf der Seite „Akquisitionsberichte“ verfügbar.<br>Weitere Informationen erhalten Sie im Abschnitt [Vergleich mit der Conversion-Rate ähnlicher Apps bei Play Store-Zugriffen](https://support.google.com/googleplay/android-developer/answer/6263332#benchmarks). |
| Personen, die die App installiert und für 1 Tag behalten haben | Ganzzahl | NEIN |  |
| Rate der Personen, die die App installiert und 1 Tag behalten haben | Dezimalzahl | NEIN |  |
| Personen, die die App installiert und für 7 Tage behalten haben | Ganzzahl | NEIN |  |
| Rate der Personen, die die App installiert und 7 Tage behalten haben | Dezimalzahl | NEIN |  |
| Personen, die die App installiert und für 15 Tage behalten haben | Ganzzahl | NEIN |  |
| Rate der Personen, die die App installiert und 15 Tage behalten haben | Dezimalzahl | NEIN |  |
| Personen, die die App installiert und für 30 Tage behalten haben | Ganzzahl | NEIN |  |
| Rate der Personen, die die App installiert und 30 Tage behalten haben | Dezimalzahl | NEIN |  |

### Unterstützte Dimensionen

| Dimension | Dateiname |
| --- | --- |
| Akquisitionskanal\* | `..._channel.csv` |
| Land | `..._country.csv` |
| Land (Zugriffe vom Play Store) | `..._play_country.csv` |
| (Organische) Suche im Play Store | `..._play_search.csv` |
| Analysierte Kanäle (UTM) | `..._utm_tagged.csv` |

**\* Hinweis**: Der Kanal „Play Store (organisch)“ ist die Summe aus „(Organische) Suche im Play Store“ und „(Organisches) Stöbern im Play Store“. Wenn Sie vermeiden möchten, dass Besucher in diesem Bericht doppelt gezählt werden, ignorieren Sie entweder die gesamte Zeile „Play Store (organisch)“ oder sowohl die Zeile zur Suche als auch die zum Stöbern.

Die Dimension „Google Suche (organisch)“ wird seit Juni 2019 nicht mehr unterstützt.

„Leistung im Play Store“ (neuer Export – verfügbar ab März 2021)

### CSV-Namen

Jede verfügbare CSV-Datei enthält Daten für einen Monat und eine Aufschlüsselung. CSV-Dateien erhalten strukturierte Namen, die das Jahr, den Monat und die Berichtsaufschlüsselung folgendermaßen darstellen:

Format Dateinamen: `store_performance_[package_name]_[yyyyMM]_[breakdown].csv`

**Hinweise:**

- Der Paketname wird unverändert in den Dateinamen aufgenommen und enthält gegebenenfalls Sonderzeichen (`.` oder `_`).
- `yyyyMM` steht für das Jahr und den Monat, z. B. `202101`.

### Befehl

`gs://[developer_bucket_id]/stats/store_performance/store_performance_[package_name]_[yyyyMM]_[breakdown].csv`

### Dateiformat

| Feld | **Format** | **Optional** | Beispiel | **Beschreibung** |
| --- | --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | `2021-01-01` | Datum, an dem der Nutzer Ihren Store-Eintrag aufgerufen hat |
| Paketname | String | NEIN | `com.example.app` | Der Paketname, zu dem die Berichtsdaten gehören |
| Land/Region | String | NEIN | `Vereinigtes Königreich` | Land oder Region, in der das Google-Konto des Nutzers registriert ist |
| Besucherquelle | String | NEIN | `Google Play-Suche` | Wie der Nutzer zu Ihrem Store-Eintrag gelangt ist:<br>- Google Play-Suche<br>- Empfehlungen durch Dritte<br>- Google Play-Erkundung<br>**Hinweis**: Kann `Other` sein, falls dieser Wert nicht den minimalen Grenzwert erreicht. |
| Suchbegriff | String | JA | `App-Store` | Der Begriff, nach dem der Nutzer gesucht hat, bevor er Ihren Store-Eintrag aufgerufen hat. Nur verfügbar für die Google Play-Suche.<br>**Hinweis**: Kann `Other` sein, falls dieser Wert nicht den minimalen Grenzwert erreicht. |
| UTM-Quelle | String | JA | `google` | Der Wert des URL-Parameters „utm\_source“ in Deeplinks zu Ihrem Store-Eintrag. Nur verfügbar für Drittanbieter-Empfehlungen.<br>**Hinweis**: Kann `Other` sein, falls dieser Wert nicht den minimalen Grenzwert erreicht. |
| UTM-Kampagne | String | JA | `Kampagne` | Der Wert des URL-Parameters „utm\_campaign“ in Deeplinks zu Ihrem Store-Eintrag. Nur verfügbar für Drittanbieter-Empfehlungen.<br> **Hinweis**: Kann `Other` sein, falls dieser Wert nicht den minimalen Grenzwert erreicht. |
| Akquisitionen über Store-Eintrag | Ganzzahl | NEIN | `10` | Anzahl der Nutzer, die den Store-Eintrag besucht und Ihre App installiert haben, ohne dass sie auf einem anderen ihrer Geräte installiert war. |
| Besucher des Store-Eintrags | Ganzzahl | NEIN | `100` | Anzahl der Nutzer, die den Store-Eintrag besucht haben, ohne dass Ihre App auf einem anderen ihrer Geräte installiert war. |
| Conversion-Rate des Store-Eintrags | Dezimalzahl | NEIN | `0.1` | Prozentsatz der Besucher Ihres Store-Eintrags, die Ihre App installiert haben.<br>**Hinweis**: Enthält keine Besuche oder Installationen von Nutzern, die Ihre App bereits auf einem anderen Gerät installiert haben. |

### Verfügbare Aufschlüsselungsstruktur

Folgende Aufschlüsselungen sind verfügbar:

| Name der Aufschlüsselung | Felder in den einzelnen CSV-Dateien (in der richtigen Reihenfolge): |
| --- | --- |
| `Land`<br>Beispiel für Dateiname:<br>`store_performance_com.example.app_202012_country.csv` | Datum, Paketname, Land, Akquisitionen über Store-Eintrag, Besucher des Store-Eintrags, Conversion-Rate des Store-Eintrags |
| `traffic_source`<br>Beispiel für Dateiname:<br>`store_performance_com.example.app_202012_traffic_source.csv` | Datum, Paketname, Besucherquelle, Suchbegriff, UTM-Quelle, UTM-Kampagne, Akquisitionen über Store-Eintrag, Besucher des Store-Eintrags, Conversion-Rate des Store-Eintrags |

**Escape-Schema**

- Verdoppeln Sie doppelte Anführungszeichen. (`"` -\> `""`)
- Wenn eine Zelle Tabulatoren, Zeilenumbrüche, doppelte Anführungszeichen oder Kommas enthält, setzen Sie die Zelle in doppelte Anführungszeichen. (`...` -\> `"..."`)

**Beispiel**

Wenn Sie alle Berichte herunterladen möchten, die im Jahr 2020 unter der Berichts-Bucket-ID `pubsite_prod_0123456789` für Ihre App mit dem Paketnamen `com.example.app` erstellt wurden, würde der Befehl folgendermaßen lauten:

gsutil cp -r gs:`//pubsite_prod_0123456789/stats/store_performance/store_performance_com.example.app_2020* /your/local/directory`

„Käufer – 7 Tage nach der Installation“ (verfügbar bis August 2021)

### Befehl

`gs://[developer_bucket_id]/acquisition/buyers_7d/buyers_7d_[package_name]_yyyyMM_[dimension].csv`

### Dateiformat

| **Feld** | **Format** | **Optional** | **Beispiele und Hinweise** |
| --- | --- | --- | --- |
| Datum | JJJJ-MM-TT | NEIN | Datum, an dem der Nutzer Ihren Store-Eintrag aufgerufen hat<br>**Hinweis**: Wenn Sie über mehrere Tage hinweg einzelne Besucher des Store-Eintrags hinzufügen, ist die Anzahl der Besucher höher als in den Ansichten der wöchentlichen oder monatlichen Kohorte. In den Ansichten der wöchentlichen und monatlichen Kohorte wird jeder Besucher nur einmal gezählt, auch wenn der Eintrag von einem Besucher mehrmals aufgerufen wurde. |
| Akquisitionskanal | String | JA | `Organisch, Google Ads, mit UTM getaggt`<br>Für die Dimension „Akquisitionskanal“ vorhanden<br>**Hinweis**: Der Kanal „Play Store (organisch)“ ist die Summe aus „(Organische) Suche im Play Store“ und „(Organisches) Stöbern im Play Store“. Um zu vermeiden, dass Besucher in diesem Bericht doppelt gezählt werden, ignorieren Sie entweder die gesamte Zeile „Play Store (organisch)“ oder sowohl die Zeile zur Suche als auch die zum Stöbern. |
| Land | String | JA | Für die Dimensionen „Land“ und „Land (Zugriffe vom Play Store)“ vorhanden |
| UTM-Quelle/-Kampagne | String | JA | Für die Dimension „Analysierte Kanäle (UTM)“ vorhanden |
| Suchbegriff | String | JA | `Beispiel: „Games“`<br>Für die Dimension „(Organische) Suche im Play Store“ vorhanden |
| Besucher des Store-Eintrags | Ganzzahl | NEIN |  |
| Personen, die die App installiert haben | Ganzzahl | NEIN |  |
| Conversion-Rate von Besuchern zu Personen, die die App installiert haben | Dezimalzahl | NEIN |  |
| Benchmark für den Medianwert der Conversion-Rate von Besuchern zu Personen, die die App installiert haben | Dezimalzahl | JA | Wird ab August 2019 nicht angegeben. Eine aktualisierte Reihe von Benchmarks mit einer neuen Berechnung ist auf der Seite „Akquisitionsberichte“ verfügbar.<br>Weitere Informationen erhalten Sie im Abschnitt [Vergleich mit der Conversion-Rate ähnlicher Apps bei Play Store-Zugriffen](https://support.google.com/googleplay/android-developer/answer/6263332#benchmarks). |
| Käufer | Ganzzahl | NEIN |  |
| Conversion-Rate von Personen, die die App installiert haben, zu Käufern | Dezimalzahl | NEIN |  |
| Wiederholungskäufer | Ganzzahl | NEIN |  |
| Conversion-Rate von Personen, die die App installiert haben, zu Wiederholungskäufern | Dezimalzahl | NEIN |  |
| Conversion-Rate von Käufern zu Wiederholungskäufern | Ganzzahl | NEIN |  |

### Unterstützte Dimensionen

| Dimension | Dateiname |
| --- | --- |
| Akquisitionskanal\* | `..._channel.csv` |
| Land | `..._country.csv` |
| Land (Zugriffe vom Play Store) | `..._play_country.csv` |
| (Organische) Suche im Play Store | `..._play_search.csv` |
| Analysierte Kanäle (UTM) | `..._utm_tagged.csv` |

**\* Hinweis**: Der Kanal „Play Store (organisch)“ ist die Summe aus „(Organische) Suche im Play Store“ und „(Organisches) Stöbern im Play Store“. Wenn Sie vermeiden möchten, dass Besucher in diesem Bericht doppelt gezählt werden, ignorieren Sie entweder die gesamte Zeile „Play Store (organisch)“ oder sowohl die Zeile zur Suche als auch die zum Stöbern.

Die Dimension „Google Suche (organisch)“ wird seit Juni 2019 nicht mehr unterstützt.

Diese Seite enthält möglicherweise Inhalte, die mithilfe von KI-Technologie übersetzt wurden. KI-Übersetzungen können Fehler enthalten.

## War das hilfreich?

Wie können wir die Seite verbessern?
