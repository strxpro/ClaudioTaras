# Bot Telegram portfolio — jak go podłączyć (krok po kroku)

Piszesz albo mówisz do bota, w dowolnym języku, np. „co nowego w zapytaniach?”, „zmień hasło Villa Dea na…”, „wyróżnij Lumo”, „nie przyjmuję teraz projektów”.
Bot pokazuje plan i czeka na ✅ (zawsze możesz „Cofnij”). Teksty tłumaczy sam na 6 języków.
Nowe zapytania z formularza przychodzą na Telegram (z załącznikami) z przyciskami **💬 Odpowiedz / ✓ Przeczytane / ✉️ Odpowiedziane / 🗄 Archiwum / WhatsApp**.
**Odpowiedź klientowi:** kliknij 💬 Odpowiedz albo po prostu odpowiedz na powiadomienie (przesuń w lewo) — tekstem lub głosówką, po polsku. Bot zrobi z tego e-mail w języku klienta, w Twoim szablonie, pokaże go i wyśle dopiero po ✅.
**Statystyki:** „ile osób było dziś na stronie?”, „skąd są odwiedzający?” albo `/stats`.
Gdy import nowego projektu się skończy, bot też da znać. Pełna konfiguracja (baza, e-maile, klucze, publikacja): **SETUP.md**. Czy wszystko działa, widzisz w panelu → **Połączenia** (tam też „Wyślij test na Telegram” i „Podłącz webhook”).

## Co jest potrzebne i ile to kosztuje

| Usługa | Do czego | Koszt |
|---|---|---|
| **Telegram** (@BotFather) | sam bot | za darmo |
| **Groq** (console.groq.com) | głosówki → tekst (Whisper) + „mózg” bota | za darmo |
| **Gemini** (aistudio.google.com) | zapasowy „mózg” / tłumaczenia | za darmo |
| **Anthropic** (opcjonalnie) | najlepsza jakość poleceń i tekstów | płatne za użycie, zwykle grosze dziennie |

Bez żadnego klucza bot i tłumaczenia też działają (darmowe Pollinations), ale wolniej, z gorszą jakością i czasem „zajęte” — **jeden darmowy klucz Groq rozwiązuje wszystko**.

## 1. Bot w Telegramie (2 min)
1. W Telegramie otwórz **@BotFather** → `/newbot` → nazwa np. „Claudio Portfolio” → login np. `claudio_portfolio_bot`.
2. Skopiuj **token** → `TELEGRAM_BOT_TOKEN`.
3. Wymyśl długi losowy ciąg (32+ znaków) → `TELEGRAM_WEBHOOK_SECRET`.
4. Twoje ID: napisz do swojego nowego bota `/start` (po kroku 3 poniżej) — odpowie Twoim numerem ID. Wpisz go jako `ADMIN_TELEGRAM_ID` (kilka osób: `123,456`).

## 2. Klucze AI (3 min)
1. **console.groq.com** → API Keys → Create → `GROQ_API_KEY` (głosówki + AI).
2. Opcjonalnie **aistudio.google.com** → Get API key → `GEMINI_API_KEY`.

## 3. Uruchom na swoim komputerze (bez publikacji)
W `.env.local` wpisz powyższe zmienne, potem w dwóch terminalach:

```bash
npm run dev
```

```bash
npm run bot:dev
```

Napisz do bota `/start`. Działa, dopóki chodzą oba polecenia. Lokalnie bot zmienia lokalną bazę (`.data/db.json`) i może importować projekty (zrzuty, wideo).

## 4. Na opublikowanej stronie (Vercel)
1. Strona na Vercel musi mieć **Supabase** (na Vercelu pliki nie są trwałe): uruchom `supabase/schema.sql` w Supabase → SQL Editor i dodaj `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.
2. W Vercel → Settings → Environment Variables dodaj: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ADMIN_TELEGRAM_ID`, `GROQ_API_KEY` (+ `GEMINI_API_KEY`), `NEXT_PUBLIC_SITE_URL`.
3. Podłącz bota do strony (raz): w panelu na opublikowanej stronie → **Połączenia → „Podłącz webhook”**, albo z komputera:

```bash
npm run bot:webhook
```

Uwaga: `npm run bot:dev` odłącza webhook (bot słucha wtedy Twojego komputera) — po testach uruchom znowu `npm run bot:webhook`.

## 5. Pomocnik na komputerze (nowe zrzuty, nowe projekty z folderów)
Bot działa na Vercelu: tam nie ma przeglądarki do nagrywania i nie widać Twojego dysku F:. Dlatego nagrania robi **pomocnik** na Twoim komputerze:

1. Mówisz botowi np. „Strona Villa Dea się zmieniła”, „W F hotel jest nowa wersja” albo „Dodaj projekt z folderu F:\Projekty\sklep” → bot pokazuje plan → ✅.
2. Bot zapisuje zlecenie w Supabase. Pomocnik sprawdza je co 10 sekund i bierze się do pracy: otwiera stronę albo sam uruchamia projekt z folderu, nagrywa wideo, zrzuty sekcji (komputer + telefon), logo, klipy, a gdy strona się zmieniła — pisze nowe opisy w 6 językach.
3. Wysyła **tylko zdjęcia tego projektu** na GitHub (`git push`) → Vercel publikuje → pomocnik czeka, aż nowe zdjęcia będą na stronie, i dopiero wtedy zapisuje projekt (otwarte strony odświeżają się same).
4. Przez cały czas jedna wiadomość na Telegramie pokazuje postęp ✅ ⏳, na końcu przyciski **🌐 Zobacz** i **↩️ Cofnij opisy**.

Uruchomienie (raz):

```bash
npm run worker:install
```

Od tej chwili pomocnik startuje sam z Windows, bez okna. Wyłączenie: `npm run worker:remove`. Bez autostartu: `npm run worker` w terminalu (Ctrl+C kończy). Log: `.data/worker.log`.
Gdy komputer jest wyłączony, bot przyjmie zlecenie i powie, że zacznie po włączeniu. `/stats` pokazuje, czy pomocnik działa i ile czeka w kolejce.

Bezpieczniki: pomocnik nie wypycha nic poza folderem zdjęć danego projektu. Gdy na komputerze leżą inne niewysłane zmiany kodu albo GitHub ma nowsze zmiany, zostawia zdjęcia w commicie na komputerze i pisze, co zrobić. Nowy projekt, którego zdjęć jeszcze nie ma na stronie, zapisuje jako szkic.

## 5a. GitHub: „dodaj projekt z gita”
Bot widzi Twoje repozytoria na GitHubie i dodaje z nich projekty:

1. Mówisz „dodaj projekt z gita” (albo `/git`, „pokaż moje repozytoria”, „dodaj z gita hotel”) → bot pokazuje listę repozytoriów, **ostatnio zmieniane na górze**, z datą ostatniego pusha, językiem, 🔒 przy prywatnych i ✓ przy tych, które już są w portfolio.
2. Klikasz repozytorium: **＋** = nowy projekt, **↻** = projekt już jest, więc zostanie nagrany od nowa. Bot pokazuje plan → ✅.
3. Pomocnik na komputerze pobiera kod (`git clone`, a za następnym razem `git pull`) do `.capture/repos/`, szuka strony online i z niej nagrywa zrzuty i wideo. Kolejność szukania: adres, który projekt ma już w portfolio, pole „Website” repozytorium, ostatni deploy na GitHubie (Vercel, Netlify). Gdy strony online nie ma, sam uruchamia projekt u siebie, jak przy folderze.
4. Potem pisze opisy w 6 językach (z kodu bierze też technologie i opis repozytorium) i dodaje projekt **na samą górę**. Projekt pamięta swoje repozytorium, więc automatyczne sprawdzanie widzi jego nowe pushe.

Ustawienia (w Vercel → Environment Variables **i** w `.env.local` na komputerze z pomocnikiem):
- `GITHUB_USER` = Twój login na GitHubie (wystarczy dla publicznych repozytoriów).
- `GITHUB_TOKEN` = token **tylko do odczytu**, żeby widzieć też prywatne. Jak go zrobić: github.com → Settings → Developer settings → **Fine-grained tokens** → Generate. Repository access: All repositories. Permissions: **Contents: Read-only** (Metadata dodaje się sam). Token nigdzie się nie zapisuje (nawet w `.git/config` klonów) ani nie trafia do logów.
- Na komputerze z pomocnikiem musi być zainstalowany **git** (git-scm.com).

## 5b. Ostatnie zmiany i automatyczne sprawdzanie stron
- **„Kiedy ostatnio były zmiany w projektach?”** albo `/zmiany`: lista od najnowszych. Przy każdym projekcie: zmiana w portfolio, zmiana na stronie online, ostatni push na GitHubie, data dodania, kiedy był sprawdzony. Bot odpowie też o jeden projekt: „kiedy zmieniałem Villa Dea?”.
- **Automatyczne sprawdzanie co 6 godzin** (o 0:00, 6:00, 12:00 i 18:00 czasu włoskiego) dla każdego projektu online:
  - Bot czyta stronę i porównuje ją z poprzednią wersją: teksty i nazwy zdjęć. Daty, ceny i liczniki pomija, bo zmieniają się codziennie. Strona, która przy każdym wejściu jest trochę inna (np. losowe opinie), jest czytana dwa razy i porównywane jest tylko to, co się nie zmienia.
  - Gdy strona naprawdę się zmieniła, pomocnik na komputerze sam nagrywa nowe zrzuty i wideo, a na Telegram przychodzi wiadomość z przyciskami **🌐** (strona), **✨ + nowe opisy** (też nowe teksty w 6 językach) i **🔕** (nie sprawdzaj tego projektu).
  - Projekty z GitHuba, które nie są online: zmianą jest nowy push.
  - Gdy strona z portfolio nie odpowiada przy 3 sprawdzeniach z rzędu, dostaniesz jedno ostrzeżenie (link w portfolio może nie działać).
  - Pierwsze sprawdzenie tylko zapamiętuje, jak strony wyglądają.
- Ustawienia mówione:
  - „sprawdzaj co 12 godzin”;
  - „wyłącz / włącz automatyczne sprawdzanie”;
  - „przy zmianie pisz też nowe opisy” (domyślnie opisy zostają, bo mogłeś je poprawiać ręcznie);
  - „nie sprawdzaj Villa Dea”;
  - „sprawdź teraz, czy strony się zmieniły”.
- `/stats` pokazuje, kiedy było ostatnie sprawdzenie i ile zmian znalazło. Sprawdzanie budzi ten sam zegar co przypomnienia (niżej).

## 6. Osobisty asystent: przypomnienia, kalendarz, raport dnia
Bot jest też Twoim asystentem. Przypomnienia, terminy i notatki zapisuje **od razu** (bez ✅). W odpowiedzi jest 🗑 Usuń, a po usunięciu ↩️ Przywróć.

- **Przypomnienia**: „Przypomnij mi jutro o 10 zadzwonić do Marco”, „za 20 minut wyjąć pizzę”, „codziennie o 9 sprawdzić maile”.
  - O czasie przychodzi wiadomość z przyciskami **✅ Zrobione**, **⏰ 10 min**, **⏰ 1 godz.** i **📅 Jutro**.
- **Kalendarz**: „W czwartek o 15 spotkanie z klientem w Olbii”, „w piątek urodziny mamy”.
  - Przy spotkaniu napiszę 1 godz. i 15 min wcześniej, a gdy podasz miejsce, dołożę 🗺 Mapę. Możesz to zmienić: „przypomnij dzień wcześniej”.
  - „Co mam jutro?”, „przesuń spotkanie na 16”, „odwołaj dentystę”.
- **Kalendarz w telefonie**:
  - Przy każdym terminie są przyciski **📅 Google Kalendarz** (dodaje jednym kliknięciem) i **🍏 iPhone / Outlook** (plik .ics).
  - `/kalendarz` daje adres całego kalendarza: dodasz go raz w telefonie i nowe terminy pojawią się same. Na iPhonie odświeża się szybko, Google robi to co kilka godzin.
- **Notatki**: „Zanotuj: skończyłem layout hotelu” trafia do wieczornego raportu. Do raportu trafia też to, co zmieniłeś przez bota, nowe zapytania i nagrania pomocnika.
- **Raport dnia** (codziennie o 20:00) zawiera:
  - ile osób było na stronie (z porównaniem do wczoraj i do średniej z 7 dni), skąd przyszły, z jakich urządzeń, które projekty oglądały i czy weszły w kontakt;
  - zapytania bez odpowiedzi i to, co dziś zrobiłeś;
  - jutrzejszy kalendarz;
  - 3 rzeczy do poprawy, plan na jutro, pomysł na ambitny system (przycisk 💡 daje kolejny) i zdanie motywacji.

  Godzinę zmienisz, mówiąc „raport o 21”, a wyłączysz go słowami „wyłącz raport”. `/raport` daje raport od razu.
- **Plan na dzień** (o 8:00) przychodzi tylko wtedy, gdy coś jest w kalendarzu albo czeka zapytanie.

**Zegar asystenta.** Wiadomości wysyła strona (`/api/cron/tick`). Budzi ją kilka „zegarów”, a każda wiadomość wychodzi tylko raz:
- pomocnik na komputerze co minutę (dokładnie co do minuty);
- GitHub Actions co ~5 min, gdy komputer jest wyłączony (`.github/workflows/assistant-clock.yml`);
- Vercel raz dziennie (dla pewności);
- każda Twoja wiadomość do bota.

`/stats` pokazuje, kiedy zegar ostatnio zadziałał.

## Przykłady poleceń
- „Co nowego w zapytaniach?” / „Pokaż ostatnie zapytanie” / „Oznacz zapytanie od Marco jako przeczytane”
- „Zmień hasło Villa Dea na: Dom nad morzem” → hasło + tłumaczenia na 6 języków
- „Przepisz teksty projektu Oltre, bardziej o AI” → nowe teksty w stylu portfolio
- „Funkcje Pizzerii: zamówienia online, ekran kuchni, śledzenie dostawy, panel menu”
- „Dodaj do Il Girasole liczbę 4,8 — ocena Google”
- „Przesuń Lumo na pierwsze miejsce” / „Wyróżnij SpabiNext” / „Ukryj Grindi Group”
- „Nie przyjmuję teraz projektów” / „Zmień telefon na …” / „Zmień moje bio na …”
- „Strona Villa Dea się zmieniła” → nowe zrzuty, wideo i opisy (robi pomocnik na komputerze)
- „W F hotel jest nowa wersja hotelu” → nagranie z folderu F:\hotel, nowe zdjęcia i opisy
- „Odśwież zrzuty Pizzerii” → same zdjęcia, opisy zostają
- „Pizzeria jest w F:\Pizzeria, odśwież ją” → zapamięta folder na przyszłość
- „Dodaj projekt https://nowastrona.it” / „Dodaj projekt z F:\Projekty\nowy”
- „Dodaj projekt z gita” / `/git` → lista repozytoriów z GitHuba, wybierasz jednym kliknięciem
- „Kiedy ostatnio były zmiany w projektach?” / `/zmiany` · „Sprawdź, czy strony się zmieniły” · „Sprawdzaj strony co 12 godzin”
- Zdjęcie z podpisem „do galerii Onda” albo „to moje zdjęcie” (portret w sekcji O mnie)
- „Cofnij”
