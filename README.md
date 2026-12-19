# Kalendarz PUŚ

Strona, na której uczniowie sprawdzają i odwołują korepetycje, a korepetytor je wpisuje. Terminy są w Twoim Kalendarzu Google, a o każdej rezygnacji ucznia dostajesz maila.

Adres strony: https://ryszardrecenzje-pixel.github.io/kalendarz-PUS/

Dopóki nie połączysz jej z Google, działa w trybie pokazowym (żółty pasek u góry) i nic nie zapisuje.

## Połączenie z Kalendarzem Google (około 10 minut, raz)

1. Zaloguj się na konto Google, którego kalendarza używasz, i wejdź na https://script.google.com. Kliknij **Nowy projekt**.
2. Usuń to, co jest w edytorze, i wklej całą zawartość pliku [`google-apps-script/Kod.gs`](google-apps-script/Kod.gs).
3. Na górze kodu wpisz swój `PIN` do panelu (tylko tutaj, nigdy w pliku na GitHubie, bo jest publiczny), ustaw swoje godziny pracy (`GODZINY`). Zapisz (Ctrl+S).
4. Wybierz u góry funkcję **testuj** i kliknij **Uruchom**. Google poprosi o zgodę na dostęp do kalendarza i wysyłanie maili. Pojawi się ostrzeżenie o niezweryfikowanej aplikacji, bo to Twój prywatny skrypt: **Zaawansowane**, potem **Przejdź do…**. Po chwili dostaniesz maila próbnego.
5. Kliknij **Wdróż**, **Nowe wdrożenie**, typ **Aplikacja internetowa**. Ustaw:
   - Wykonaj jako: **Ja**
   - Kto ma dostęp: **Każdy** (nie „Każdy, kto ma konto Google”)
6. Skopiuj adres kończący się na `/exec` i wklej go w pliku [`config.js`](config.js) między apostrofy. Zapisz zmianę na GitHubie. Po 1–2 minutach żółty pasek zniknie.

**Po każdej zmianie w skrypcie:** Wdróż, Zarządzaj wdrożeniami, ołówek, Wersja: **Nowa wersja**, Wdróż. Adres zostaje ten sam.

## Co widzi uczeń

- Tydzień z wolnymi (szary) i zajętymi (zielony) godzinami oraz liczbę zajętych godzin. Bez nazwisk.
- Swoje zajęcia na żółto, po wpisaniu nazwiska i pierwszej litery imienia. Może je odwołać i widzi wtedy cenę oraz opłatę. Nie może rezerwować.

| Rezygnacja ucznia | Opłata |
|---|---|
| 12 godzin lub więcej przed zajęciami | brak |
| mniej niż 12 godzin | połowa ceny |
| mniej niż 6 godzin | cała cena |

Strona nie pobiera pieniędzy, tylko informuje o opłacie.

## Panel korepetytora

Kliknij **PUŚ** w nagłówku strony i wpisz PIN. Po 5 błędnych próbach panel blokuje się na 15 minut, a Ty dostajesz maila.

- **Zajęcia:** dodajesz zajęcia jednorazowe albo stałe (co tydzień, co dwa lub trzy tygodnie, co miesiąc), odwołujesz pojedyncze terminy (uczeń nic nie płaci) i kończysz stałe zajęcia. „Co miesiąc” oznacza ten sam z kolei dzień tygodnia, np. zawsze drugi czwartek.
- **Uczniowie i ceny:** cena za jedne zajęcia każdego ucznia, taka sama za 60 i 45 minut. Nowa cena obowiązuje od dnia zmiany.
- **Podsumowanie miesiąca:** odbyte i odwołane godziny oraz zarobek. Odbyte są zajęcia, które już się skończyły i nie zostały odwołane. Zarobek to ich ceny plus opłaty za późne odwołania. To kwoty należne, strona nie wie, kto już zapłacił.

## Jak to działa

- Wszystko, co masz w Kalendarzu Google w godzinach pracy, uczniowie widzą jako „zajęte”, bez tytułu.
- Wydarzenie całodniowe zajmuje dzień tylko wtedy, gdy ma w nazwie „urlop”, „wolne”, „nieobecność” lub „zajęte”.
- Zajęcia możesz przesunąć w Kalendarzu Google. Uczeń zobaczy nową godzinę. Nowe zajęcia dodawaj w panelu, bo tylko wtedy strona wie, czyje są.
- Odwołane zajęcia zostają w kalendarzu jako szary wpis „ODWOŁANE”. Nie usuwaj ich, bo z nich liczy się podsumowanie.

## Warto wiedzieć

- Uczniowie nie mają haseł. Kto zna nazwisko i pierwszą literę imienia ucznia, może zobaczyć jego zajęcia i cenę oraz je odwołać.
- Dwóch uczniów z tym samym nazwiskiem i literą strona nie odróżni, więc nie pozwoli dodać drugiego. Dopisz mu coś do nazwiska, np. „Nowak Młodszy”, i powiedz, żeby tak się wpisywał.
