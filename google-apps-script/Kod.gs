/**
 * Kalendarz PUŚ: zaplecze w Google Apps Script.
 * Działa na koncie Google korepetytora: czyta i zapisuje Kalendarz Google
 * oraz wysyła maile. Instrukcja uruchomienia jest w pliku README.md.
 */

// ===================== USTAWIENIA: TO MOŻESZ ZMIENIAĆ =====================
const USTAWIENIA = {
  // PIN do panelu korepetytora. Wpisz go TYLKO w skrypcie na swoim koncie Google.
  // Plik na GitHubie jest publiczny, więc tam ma zostać pusty. Puste = panel wyłączony.
  PIN: '',

  // Godziny, w których uczysz. Dzień bez godzin = [].
  GODZINY: {
    poniedzialek: ['8:00-21:00'],
    wtorek:       ['8:00-21:00'],
    sroda:        ['8:00-21:00'],
    czwartek:     ['8:00-21:00'],
    piatek:       ['8:00-21:00'],
    sobota:       ['8:00-21:00'],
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
      // Panel korepetytora: wszystko za PIN-em
      case 'panel':     return zPinem_(dane, panel_);
      case 'dodajStale':   return zPinem_(dane, function () { return dodajStale_(dane); });
      case 'zakonczStale': return zPinem_(dane, function () { return zakonczStale_(dane.id); });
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
  const pojedyncze = moje_(uczen).filter(function (z) { return !z.stale; });
  if (pojedyncze.length >= USTAWIENIA.MAKS_REZERWACJI) {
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
  const wydarzenie = wydarzeniaUcznia_(uczen).filter(function (w) { return idTerminu_(w) === id; })[0];
  if (!wydarzenie) odmowa_('Nie znaleziono tych zajęć. Mogły się już zacząć albo zostały odwołane.');

  const start = new Date(wydarzenie.getStartTime().getTime());
  const procent = procentOplaty_(start, teraz);
  // Uczeń musi widzieć aktualną opłatę, zanim potwierdzi.
  if (procent !== procentNaEkranie) {
    odmowa_('Opłata za rezygnację zmieniła się, bo zajęcia są coraz bliżej. Otwórz odwoływanie jeszcze raz i sprawdź kwotę.');
  }

  const oplata = opisOplaty_(procent);
  if (procent > 0) {
    // Ślad do rozliczenia; nie zajmuje terminu (patrz blokuje_).
    const slad = kalendarz_().createEvent('ODWOŁANE (' + procent + '% stawki): ' + uczen.nazwa,
      start, new Date(wydarzenie.getEndTime().getTime()),
      { description: 'Rezygnacja: ' + data_(teraz) + '. Do zapłaty: ' + oplata + '.' });
    slad.setTag('status', 'odwolane');
  }
  wydarzenie.deleteEvent(); // przy zajęciach cotygodniowych usuwa tylko ten jeden termin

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
          zajety: kolizja,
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

/** Wszystkie przyszłe zajęcia uczniów: pojedyncze (tag) i cotygodniowe (lista stałych). */
function zajecia_() {
  const teraz = new Date();
  const stale = stale_();
  return kalendarz_()
    .getEvents(teraz, new Date(teraz.getTime() + (USTAWIENIA.DNI_NAPRZOD + 2) * 24 * GODZINA))
    .filter(function (w) { return w.getStartTime().getTime() > teraz.getTime() && w.getTag('status') !== 'odwolane'; })
    .map(function (w) {
      const s = stale[w.getId()];
      return {
        wydarzenie: w, stale: !!s,
        klucz: s ? s.klucz : w.getTag('uczen'),
        nazwa: s ? s.nazwa : w.getTitle().replace('Korepetycje: ', ''),
      };
    })
    .filter(function (z) { return z.klucz; });
}

function wydarzeniaUcznia_(uczen) {
  return zajecia_().filter(function (z) { return z.klucz === uczen.klucz; })
    .map(function (z) { return z.wydarzenie; });
}

/** Wszystkie terminy jednej serii mają w Google to samo id, stąd dodana godzina. */
function idTerminu_(w) {
  return w.getId() + '|' + w.getStartTime().getTime();
}

function moje_(uczen) {
  return zajecia_().filter(function (z) { return z.klucz === uczen.klucz; }).map(function (z) {
    return {
      id: idTerminu_(z.wydarzenie),
      start: new Date(z.wydarzenie.getStartTime().getTime()).toISOString(),
      koniec: new Date(z.wydarzenie.getEndTime().getTime()).toISOString(),
      stale: z.stale,
    };
  });
}

// --------------------------- panel korepetytora ---------------------------

/** Po 5 błędnych PIN-ach panel blokuje się na 15 minut, żeby nie dało się go zgadnąć. */
function zPinem_(dane, zadanie) {
  return zBlokada_(function () {
    if (!USTAWIENIA.PIN) odmowa_('Panel jest wyłączony. Wpisz PIN w ustawieniach skryptu na koncie Google.');
    const pamiec = CacheService.getScriptCache();
    const bledy = Number(pamiec.get('zlePiny') || 0);
    if (bledy >= 5) odmowa_('Za dużo błędnych prób. Spróbuj ponownie za 15 minut.');
    if (String(dane.pin) !== String(USTAWIENIA.PIN)) {
      pamiec.put('zlePiny', String(bledy + 1), 15 * 60);
      if (bledy + 1 === 5) {
        mail_('Kalendarz PUŚ: błędne próby wejścia do panelu',
          'Ktoś 5 razy wpisał zły PIN. Panel jest zablokowany na 15 minut. Jeśli to nie Ty, zmień PIN na dłuższy.');
      }
      odmowa_('Błędny PIN.');
    }
    if (bledy) pamiec.remove('zlePiny');
    return zadanie();
  });
}

function panel_() {
  const stale = stale_();
  return {
    ok: true,
    zajecia: zajecia_().map(function (z) {
      return {
        start: new Date(z.wydarzenie.getStartTime().getTime()).toISOString(),
        koniec: new Date(z.wydarzenie.getEndTime().getTime()).toISOString(),
        nazwa: z.nazwa, stale: z.stale,
      };
    }),
    stale: Object.keys(stale).map(function (id) {
      return { id: id, nazwa: stale[id].nazwa, dzien: stale[id].dzien, godzina: stale[id].godzina };
    }),
  };
}

/** Lista zajęć cotygodniowych: id serii -> { nazwa, klucz, dzien, godzina }. */
function stale_() {
  const wszystkie = PropertiesService.getScriptProperties().getProperties();
  const wynik = {};
  Object.keys(wszystkie).forEach(function (k) {
    if (k.indexOf('stale:') === 0) wynik[k.slice(6)] = JSON.parse(wszystkie[k]);
  });
  return wynik;
}

/** Cotygodniowe zajęcia bez daty końcowej. dzien: 0 = niedziela … 6 = sobota. */
function dodajStale_(dane) {
  const imie = String(dane.imie || '').trim();
  if (!/^\p{L}[\p{L} '’-]{0,29}$/u.test(imie)) odmowa_('Wpisz imię ucznia.');
  const uczen = uczen_({ nazwisko: dane.nazwisko, inicjal: imie.charAt(0) });
  const nazwa = ladnie_(dane.nazwisko) + ' ' + ladnie_(imie);
  const dzien = Number(dane.dzien);
  if (!DNI[dzien] || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dane.godzina)) odmowa_('Wybierz dzień i godzinę.');

  // Najbliższe 8 terminów w ten dzień tygodnia
  const teraz = new Date();
  const dzis = Utilities.formatDate(teraz, STREFA, 'yyyy-MM-dd');
  const terminy = [];
  for (let i = 0; terminy.length < 8; i++) {
    const d = new Date(Date.parse(dzis + 'T12:00:00Z') + i * 24 * GODZINA);
    if (d.getUTCDay() !== dzien) continue;
    const od = Utilities.parseDate(d.toISOString().slice(0, 10) + ' ' + dane.godzina, STREFA, 'yyyy-MM-dd HH:mm');
    if (od.getTime() > teraz.getTime()) terminy.push(od.getTime());
  }
  const dlugosc = USTAWIENIA.DLUGOSC_MINUT * 60000;
  const zajete = kalendarz_().getEvents(teraz, new Date(terminy[7] + dlugosc)).filter(blokuje_);
  const kolizja = function (od) {
    return zajete.filter(function (w) {
      return w.getStartTime().getTime() < od + dlugosc && w.getEndTime().getTime() > od;
    })[0];
  };
  const kolizje = terminy.filter(kolizja);
  if (kolizje.length === terminy.length) odmowa_('Ten termin jest zajęty przez najbliższe 8 tygodni. Wybierz inny.');
  if (kolizje.length && !dane.pomin) {
    return { ok: true, kolizje: kolizje.map(function (od) {
      return { start: new Date(od).toISOString(), co: kolizja(od).getTitle() };
    }) };
  }

  const pierwszy = terminy.filter(function (od) { return !kolizja(od); })[0];
  const powtarzanie = CalendarApp.newRecurrence();
  powtarzanie.addWeeklyRule();
  powtarzanie.setTimeZone(STREFA);
  kolizje.filter(function (od) { return od > pierwszy; })
    .forEach(function (od) { powtarzanie.addDateExclusion(new Date(od)); });
  const seria = kalendarz_().createEventSeries('Korepetycje: ' + nazwa, new Date(pierwszy), new Date(pierwszy + dlugosc),
    powtarzanie, { description: 'Stałe zajęcia co tydzień. Dodane w panelu Kalendarza PUŚ.' });
  PropertiesService.getScriptProperties().setProperty('stale:' + seria.getId(), JSON.stringify(
    { nazwa: nazwa, klucz: uczen.klucz, dzien: dzien, godzina: dane.godzina, od: pierwszy }));
  return { ok: true, nazwa: nazwa, start: new Date(pierwszy).toISOString() };
}

/** Kończy serię od teraz. Zajęcia, które już były, zostają w kalendarzu. */
function zakonczStale_(id) {
  const wpis = stale_()[id];
  if (!wpis) odmowa_('Te stałe zajęcia są już zakończone.');
  const seria = kalendarz_().getEventSeriesById(id);
  const teraz = new Date();
  if (seria && wpis.od > teraz.getTime()) {
    seria.deleteEventSeries();
  } else if (seria) {
    const odbyte = kalendarz_().getEvents(new Date(wpis.od), teraz)
      .filter(function (w) { return w.getId() === id; })
      .map(function (w) { return w.getStartTime().getTime(); });
    const powtarzanie = CalendarApp.newRecurrence();
    powtarzanie.addWeeklyRule().until(teraz);
    powtarzanie.setTimeZone(STREFA);
    // Odwołane tygodnie nie mogą wrócić do kalendarza.
    const pierwszyDzien = Utilities.formatDate(new Date(wpis.od), STREFA, 'yyyy-MM-dd');
    for (let i = 0; ; i++) {
      const dzien = new Date(Date.parse(pierwszyDzien + 'T12:00:00Z') + i * 7 * 24 * GODZINA).toISOString().slice(0, 10);
      const od = Utilities.parseDate(dzien + ' ' + wpis.godzina, STREFA, 'yyyy-MM-dd HH:mm');
      if (od.getTime() > teraz.getTime()) break;
      if (odbyte.indexOf(od.getTime()) < 0) powtarzanie.addDateExclusion(od);
    }
    seria.setRecurrence(powtarzanie, new Date(wpis.od), new Date(wpis.od + USTAWIENIA.DLUGOSC_MINUT * 60000));
  }
  PropertiesService.getScriptProperties().deleteProperty('stale:' + id);
  return { ok: true };
}

// -------------------------------- pomocnicze ------------------------------

function uczen_(dane) {
  const nazwisko = String(dane.nazwisko || '').trim().replace(/\s+/g, ' ');
  const inicjal = String(dane.inicjal || '').trim().toLocaleUpperCase('pl');
  if (!/^\p{L}[\p{L} '’-]{1,39}$/u.test(nazwisko)) odmowa_('Wpisz nazwisko (same litery).');
  if (!/^\p{L}$/u.test(inicjal)) odmowa_('Wpisz pierwszą literę imienia.');
  return { nazwa: ladnie_(nazwisko) + ' ' + inicjal + '.', klucz: klucz_(nazwisko + ' ' + inicjal) };
}

/** „nowak-kos” -> „Nowak-Kos” */
function ladnie_(tekst) {
  return String(tekst).trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
    .replace(/(^|[ '’-])(\p{L})/gu, function (_, przed, litera) { return przed + litera.toLocaleUpperCase('pl'); });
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
