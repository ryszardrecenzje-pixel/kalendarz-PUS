/**
 * Kalendarz PUŚ: zaplecze w Google Apps Script.
 * Działa na koncie Google korepetytora: czyta i zapisuje Kalendarz Google
 * oraz wysyła maile. Instrukcja uruchomienia jest w pliku README.md.
 */

// ===================== USTAWIENIA: TO MOŻESZ ZMIENIAĆ =====================
const USTAWIENIA = {
  // Godziny, w których uczysz. Dzień bez godzin = [].
  GODZINY: {
    poniedzialek: ['15:00-20:00'],
    wtorek:       ['15:00-20:00'],
    sroda:        ['15:00-20:00'],
    czwartek:     ['15:00-20:00'],
    piatek:       ['15:00-20:00'],
    sobota:       ['10:00-14:00'],
    niedziela:    [],
  },
  DLUGOSC_MINUT: 60,          // długość jednych zajęć
  STAWKA_ZL: 0,               // cena zajęć; 0 = strona nie pokazuje kwot, tylko „połowa” / „całość”
  DNI_NAPRZOD: 30,            // na ile dni do przodu można rezerwować
  MIN_GODZIN_PRZED: 3,        // najpóźniej ile godzin przed zajęciami można je zarezerwować
  MAKS_REZERWACJI: 8,         // ile przyszłych zajęć może mieć jeden uczeń

  // Kto może rezerwować. Pusta lista = każdy, kto ma link.
  // Przykład: ['Kowalski J', 'Nowak A']
  UCZNIOWIE: [],

  EMAIL: '',                  // puste = adres konta Google, na którym działa skrypt
  ID_KALENDARZA: '',          // puste = główny kalendarz tego konta
};
// ==========================================================================

const STREFA = 'Europe/Warsaw';
const GODZINA = 3600 * 1000;
const DNI = ['niedziela', 'poniedzialek', 'wtorek', 'sroda', 'czwartek', 'piatek', 'sobota'];

/** Uruchom raz ręcznie: nadaje uprawnienia i wysyła mail próbny. */
function testuj() {
  const wolne = terminy_().filter(function (t) { return t.wolny; }).length;
  MailApp.sendEmail(email_(), 'Kalendarz PUŚ działa',
    'Połączenie z Kalendarzem Google działa. Wolnych terminów do rezerwacji: ' + wolne + '.');
}

function doGet() {
  return json_({ ok: true, informacja: 'Zaplecze Kalendarza PUŚ działa.' });
}

function doPost(e) {
  try {
    return json_(obsluz_(JSON.parse(e.postData.contents)));
  } catch (blad) {
    console.error(blad);
    return json_({ ok: false, blad: 'Coś poszło nie tak po stronie kalendarza. Spróbuj ponownie za chwilę.' });
  }
}

function obsluz_(dane) {
  try {
    switch (dane.akcja) {
      case 'terminy':   return { ok: true, ustawienia: publiczne_(), terminy: terminy_() };
      case 'moje':      return { ok: true, zajecia: moje_(uczen_(dane)) };
      case 'rezerwuj':  return zBlokada_(function () { return rezerwuj_(uczen_(dane), dane.start); });
      case 'odwolaj':   return zBlokada_(function () { return odwolaj_(uczen_(dane), dane.id, dane.procent); });
      default:          return odmowa_('Nieznane polecenie.');
    }
  } catch (blad) {
    if (blad && blad.dlaUcznia) return { ok: false, blad: blad.message };
    throw blad;
  }
}

// ------------------------------- rezerwacja -------------------------------

function rezerwuj_(uczen, start) {
  const lista = USTAWIENIA.UCZNIOWIE.map(function (u) { return klucz_(u); });
  if (lista.length && lista.indexOf(uczen.klucz) < 0) {
    odmowa_('Nie ma Cię na liście uczniów. Sprawdź pisownię nazwiska albo napisz do korepetytora.');
  }
  const termin = terminy_().filter(function (t) { return t.start === start; })[0];
  if (!termin || !termin.wolny) odmowa_('Ten termin jest już niedostępny. Wybierz inny.');
  if (moje_(uczen).length >= USTAWIENIA.MAKS_REZERWACJI) {
    odmowa_('Masz już ' + USTAWIENIA.MAKS_REZERWACJI + ' zaplanowanych zajęć. To najwięcej, ile można zarezerwować naraz.');
  }

  const od = new Date(termin.start);
  const wydarzenie = kalendarz_().createEvent('Korepetycje: ' + uczen.nazwa, od, new Date(termin.koniec),
    { description: 'Rezerwacja ze strony Kalendarz PUŚ.' });
  wydarzenie.setTag('uczen', uczen.klucz);

  const mail = mail_('Nowa rezerwacja: ' + uczen.nazwa + ', ' + data_(od),
    uczen.nazwa + ' rezerwuje zajęcia.\n\nTermin: ' + data_(od));
  return { ok: true, start: termin.start, powiadomiono: mail };
}

// -------------------------------- rezygnacja ------------------------------

/** Ile procent stawki kosztuje rezygnacja w tej chwili. */
function procentOplaty_(start, teraz) {
  const zostalo = start.getTime() - teraz.getTime();
  if (zostalo < 6 * GODZINA) return 100;
  if (zostalo < 12 * GODZINA) return 50;
  return 0;
}

function odwolaj_(uczen, id, procentNaEkranie) {
  const teraz = new Date();
  const wydarzenie = wydarzeniaUcznia_(uczen).filter(function (w) { return w.getId() === id; })[0];
  if (!wydarzenie) odmowa_('Nie znaleziono tych zajęć. Mogły się już zacząć albo zostały odwołane.');

  const start = new Date(wydarzenie.getStartTime().getTime());
  const procent = procentOplaty_(start, teraz);
  // Uczeń musi widzieć aktualną opłatę, zanim potwierdzi.
  if (procent !== procentNaEkranie) {
    odmowa_('Opłata za rezygnację zmieniła się, bo zajęcia są coraz bliżej. Otwórz odwoływanie jeszcze raz i sprawdź kwotę.');
  }

  const oplata = opisOplaty_(procent);
  if (procent === 0) {
    wydarzenie.deleteEvent();
  } else {
    // Zostaje w kalendarzu jako ślad do rozliczenia; termin i tak się zwalnia.
    wydarzenie.setTag('status', 'odwolane');
    wydarzenie.setTitle('ODWOŁANE (' + procent + '% stawki): ' + uczen.nazwa);
    wydarzenie.setDescription('Rezygnacja: ' + data_(teraz) + '. Do zapłaty: ' + oplata + '.');
  }

  const mail = mail_('Rezygnacja: ' + uczen.nazwa + ', ' + data_(start),
    uczen.nazwa + ' rezygnuje z zajęć.\n\nTermin zajęć: ' + data_(start) +
    '\nRezygnacja złożona: ' + data_(teraz) + '\nOpłata: ' + oplata);
  return { ok: true, start: start.toISOString(), procent: procent, powiadomiono: mail };
}

function opisOplaty_(procent) {
  if (procent === 0) return 'brak (co najmniej 12 godzin przed zajęciami)';
  const kwota = USTAWIENIA.STAWKA_ZL
    ? ', czyli ' + String(USTAWIENIA.STAWKA_ZL * procent / 100).replace('.', ',') + ' zł' : '';
  return (procent === 50 ? 'połowa stawki' : 'cała stawka') + kwota;
}

// --------------------------------- terminy --------------------------------

/** Wszystkie terminy w zakresie rezerwacji. Nie zdradza, kto zajął termin. */
function terminy_() {
  const teraz = new Date();
  const najwczesniej = teraz.getTime() + USTAWIENIA.MIN_GODZIN_PRZED * GODZINA;
  const zajete = kalendarz_()
    .getEvents(teraz, new Date(teraz.getTime() + (USTAWIENIA.DNI_NAPRZOD + 2) * 24 * GODZINA))
    .filter(blokuje_)
    .map(function (w) { return [w.getStartTime().getTime(), w.getEndTime().getTime()]; });

  const wynik = [];
  const dzis = Utilities.formatDate(teraz, STREFA, 'yyyy-MM-dd');
  for (let i = 0; i <= USTAWIENIA.DNI_NAPRZOD; i++) {
    const dzien = new Date(Date.parse(dzis + 'T12:00:00Z') + i * 24 * GODZINA);
    const dataDnia = dzien.toISOString().slice(0, 10);
    (USTAWIENIA.GODZINY[DNI[dzien.getUTCDay()]] || []).forEach(function (zakres) {
      const granice = zakres.split('-').map(minuty_);
      for (let m = granice[0]; m + USTAWIENIA.DLUGOSC_MINUT <= granice[1]; m += USTAWIENIA.DLUGOSC_MINUT) {
        const od = Utilities.parseDate(dataDnia + ' ' + zegar_(m), STREFA, 'yyyy-MM-dd HH:mm').getTime();
        const doKiedy = od + USTAWIENIA.DLUGOSC_MINUT * 60000;
        if (od <= teraz.getTime()) continue;
        const kolizja = zajete.some(function (z) { return z[0] < doKiedy && z[1] > od; });
        wynik.push({
          start: new Date(od).toISOString(),
          koniec: new Date(doKiedy).toISOString(),
          wolny: !kolizja && od >= najwczesniej,
        });
      }
    });
  }
  return wynik;
}

/** Czy wydarzenie z kalendarza zajmuje termin. */
function blokuje_(w) {
  if (w.getTag('status') === 'odwolane') return false;
  // Całodniowe (np. urodziny) nie blokują, chyba że w nazwie jest urlop, wolne, nieobecność lub zajęte.
  if (w.isAllDayEvent()) return /urlop|wolne|nieobecn|zajęt/i.test(w.getTitle());
  return true;
}

function wydarzeniaUcznia_(uczen) {
  const teraz = new Date();
  return kalendarz_()
    .getEvents(teraz, new Date(teraz.getTime() + 90 * 24 * GODZINA))
    .filter(function (w) {
      return w.getTag('uczen') === uczen.klucz && w.getTag('status') !== 'odwolane' &&
        w.getStartTime().getTime() > teraz.getTime();
    });
}

function moje_(uczen) {
  return wydarzeniaUcznia_(uczen).map(function (w) {
    return {
      id: w.getId(),
      start: new Date(w.getStartTime().getTime()).toISOString(),
      koniec: new Date(w.getEndTime().getTime()).toISOString(),
    };
  });
}

// -------------------------------- pomocnicze ------------------------------

function uczen_(dane) {
  const nazwisko = String(dane.nazwisko || '').trim().replace(/\s+/g, ' ');
  const inicjal = String(dane.inicjal || '').trim().toLocaleUpperCase('pl');
  if (!/^\p{L}[\p{L} '’-]{1,39}$/u.test(nazwisko)) odmowa_('Wpisz nazwisko (same litery).');
  if (!/^\p{L}$/u.test(inicjal)) odmowa_('Wpisz pierwszą literę imienia.');
  const ladne = nazwisko.toLocaleLowerCase('pl').replace(/(^|[ '’-])(\p{L})/gu, function (_, przed, litera) {
    return przed + litera.toLocaleUpperCase('pl');
  });
  return { nazwa: ladne + ' ' + inicjal + '.', klucz: klucz_(nazwisko + ' ' + inicjal) };
}

/** „Wójcik A.” i „wojcik a” to ta sama osoba. */
function klucz_(tekst) {
  return tekst.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[^\p{L}]/gu, '');
}

function publiczne_() {
  return { dlugosc: USTAWIENIA.DLUGOSC_MINUT, stawka: USTAWIENIA.STAWKA_ZL };
}

function kalendarz_() {
  return USTAWIENIA.ID_KALENDARZA
    ? CalendarApp.getCalendarById(USTAWIENIA.ID_KALENDARZA) : CalendarApp.getDefaultCalendar();
}

function email_() {
  return USTAWIENIA.EMAIL || Session.getEffectiveUser().getEmail();
}

/** Zapis w kalendarzu już się udał, więc błąd maila nie może go cofnąć. */
function mail_(temat, tresc) {
  try {
    MailApp.sendEmail(email_(), temat, tresc);
    return true;
  } catch (blad) {
    console.error(blad);
    return false;
  }
}

/** Dwóch uczniów nie zajmie tego samego terminu w tej samej chwili. */
function zBlokada_(zadanie) {
  const blokada = LockService.getScriptLock();
  if (!blokada.tryLock(15000)) odmowa_('Ktoś właśnie zapisuje się na zajęcia. Spróbuj ponownie za chwilę.');
  try { return zadanie(); } finally { blokada.releaseLock(); }
}

function odmowa_(tekst) {
  const blad = new Error(tekst);
  blad.dlaUcznia = true;
  throw blad;
}

function minuty_(hhmm) {
  const czesci = hhmm.trim().split(':');
  return Number(czesci[0]) * 60 + Number(czesci[1]);
}

function zegar_(m) {
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}

function data_(d) {
  return Utilities.formatDate(d, STREFA, 'dd.MM.yyyy HH:mm');
}

function json_(obiekt) {
  return ContentService.createTextOutput(JSON.stringify(obiekt)).setMimeType(ContentService.MimeType.JSON);
}
