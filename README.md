# Kalendarz PUŚ

Strona, na której uczniowie sami rezerwują i odwołują korepetycje. Terminy trafiają do Twojego Kalendarza Google, a o każdej rezerwacji i rezygnacji dostajesz maila.

Adres strony: https://ryszardrecenzje-pixel.github.io/kalendarz-PUS/

Dopóki nie połączysz jej z Google, działa w trybie pokazowym (żółty pasek u góry) i nic nie zapisuje.

## Połączenie z Kalendarzem Google (około 10 minut, raz)

1. Zaloguj się na konto Google, którego kalendarza używasz, i wejdź na https://script.google.com. Kliknij **Nowy projekt**.
2. Usuń to, co jest w edytorze, i wklej całą zawartość pliku [`google-apps-script/Kod.gs`](google-apps-script/Kod.gs).
3. Na górze kodu wpisz swój `PIN` do panelu (tylko tutaj, nigdy w pliku na GitHubie, bo jest publiczny), ustaw swoje godziny pracy (`GODZINY`) i cenę (`STAWKA_ZL`, osobno za 60 i 45 minut). Zapisz (Ctrl+S).
4. Wybierz u góry funkcję **testuj** i kliknij **Uruchom**. Google poprosi o zgodę na dostęp do kalendarza i wysyłanie maili. Pojawi się ostrzeżenie o niezweryfikowanej aplikacji, bo to Twój prywatny skrypt: **Zaawansowane**, potem **Przejdź do…**. Po chwili dostaniesz maila próbnego.
5. Kliknij **Wdróż**, **Nowe wdrożenie**, typ **Aplikacja internetowa**. Ustaw:
   - Wykonaj jako: **Ja**
   - Kto ma dostęp: **Każdy** (nie „Każdy, kto ma konto Google”)
6. Skopiuj adres kończący się na `/exec` i wklej go w pliku [`config.js`](config.js) między apostrofy. Zapisz zmianę na GitHubie. Po 1–2 minutach żółty pasek zniknie.

**Po każdej zmianie w skrypcie:** Wdróż, Zarządzaj wdrożeniami, ołówek, Wersja: **Nowa wersja**, Wdróż. Adres zostaje ten sam.

## Panel korepetytora

Kliknij **PUŚ** w nagłówku strony i wpisz PIN. Zobaczysz wszystkich zapisanych uczniów na najbliższe 30 dni i dodasz stałe zajęcia: co tydzień, co dwa tygodnie, co trzy tygodnie albo co miesiąc. Dzień tygodnia wynika z daty pierwszych zajęć.

- „Co miesiąc” oznacza ten sam z kolei dzień tygodnia, np. zawsze drugi czwartek miesiąca.
- Uczeń widzi swoje stałe zajęcia po wpisaniu nazwiska i pierwszej litery imienia (Nowak, T). Może odwołać pojedynczy termin na zwykłych zasadach.
- **Zakończ** usuwa wszystkie przyszłe terminy ucznia. Te, które już były, zostają w kalendarzu.
- Przy dodawaniu strona sprawdza, czy 8 pierwszych terminów jest wolnych, i pyta, co zrobić z zajętymi.
- Po 5 błędnych PIN-ach panel blokuje się na 15 minut, a Ty dostajesz maila.

## Kolory w kalendarzu

- Szary: wolne, można zarezerwować. Uczeń wybiera godzinę, minuty (co 5) i długość: 60 albo 45 minut.
- Zielony: zajęte.
- Żółty: zajęcia ucznia, który wpisał swoje nazwisko i literę imienia.
- W paski: nie można rezerwować (minęło, za mało czasu do zajęć albo dzień bez zajęć).

## Jak to działa

- Wolne godziny to Twoje `GODZINY` minus wszystko, co już masz w Kalendarzu Google. Żeby zablokować termin, dodaj w nim zwykłe wydarzenie.
- Wydarzenie całodniowe blokuje dzień tylko wtedy, gdy ma w nazwie „urlop”, „wolne”, „nieobecność” lub „zajęte”.
- Zajęcia możesz przesunąć w Kalendarzu Google. Uczeń zobaczy nową godzinę.
- Uczniowie nie widzą nazwisk innych osób, tylko że termin jest zajęty.

| Rezygnacja | Opłata |
|---|---|
| 12 godzin lub więcej przed zajęciami | brak |
| mniej niż 12 godzin | połowa stawki |
| mniej niż 6 godzin | cała stawka |

Płatna rezygnacja zostaje w kalendarzu jako „ODWOŁANE (50% stawki): Kowalski J.”, żebyś pamiętał o rozliczeniu. Termin jest znowu wolny dla innych. Strona nie pobiera pieniędzy, tylko informuje o opłacie.

## Warto wiedzieć

- Nie ma haseł. Kto zna nazwisko i pierwszą literę imienia ucznia, może zobaczyć i odwołać jego zajęcia.
- Dwie osoby z tym samym nazwiskiem i literą (np. rodzeństwo) są dla strony jedną osobą. Jedna z nich może dopisać coś do nazwiska, np. „Kowalski Jan”.
- Listę osób, które mogą rezerwować, ustawisz w `UCZNIOWIE` w skrypcie. Skrypt trzymasz na swoim koncie Google, więc nie wpisuj nazwisk do pliku na GitHubie, bo jest publiczny.
