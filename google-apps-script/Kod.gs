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
    poniedzialek: ['8:00-20:00'],
    wtorek:       ['8:00-20:00'],
    sroda:        ['8:00-20:00'],
    czwartek:     ['8:00-20:00'],
    piatek:       ['8:00-20:00'],
    sobota:       ['10:00-14:00'],
    niedziela:    [],
  },
  DLUGOSCI: [60, 45],         // długości zajęć do wyboru, w minutach
  STAWKA_ZL: { 60: 0, 45: 0 }, // cena zajęć dla każdej długości; 0 = strona nie pokazuje kwot, tylko „połowa” / „całość”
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
const CO_ILE = { '1': 'co tydzień', '2': 'co 2 tygodnie', '3': 'co 3 tygodnie', miesiac: 'co miesiąc' };
const DNI = ['niedziela', 'poniedzialek', 'wtorek', 'sroda', 'czwartek', 'piatek', 'sobota'];

/** Uruchom raz ręcznie: nadaje uprawnienia i wysyła mail próbny. */
function testuj() {
  const zajete = terminy_().zajete.length;
  MailApp.sendEmail(email_(), 'Kalendarz PUŚ działa',
    'Połączenie z Kalendarzem Google działa. Zajętych terminów w najbliższych ' + USTAWIENIA.DNI_NAPRZOD + ' dniach: ' + zajete + '.');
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
      case 'terminy':   return Object.assign({ ok: true, ustawienia: publiczne_() }, terminy_());
      case 'moje':      return { ok: true, zajecia: moje_(uczen_(dane)) };
      case 'rezerwuj':  return zBlokada_(function () { return rezerwuj_(uczen_(dane), dane); });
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

function rezerwuj_(uczen, dane) {
  const lista = USTAWIENIA.UCZNIOWIE.map(function (u) { return klucz_(u); });
  if (lista.length && lista.indexOf(uczen.klucz) < 0) {
    odmowa_('Nie ma Cię na liście uczniów. Sprawdź pisownię nazwiska albo napisz do korepetytora.');
  }
  const termin = sprawdzTermin_(dane);
  const pojedyncze = moje_(uczen).filter(function (z) { return !z.stale; });
  if (pojedyncze.length >= USTAWIENIA.MAKS_REZERWACJI) {
    odmowa_('Masz już ' + USTAWIENIA.MAKS_REZERWACJI + ' zaplanowanych zajęć. To najwięcej, ile można zarezerwować naraz.');
  }

  const od = new Date(termin.od);
  const wydarzenie = kalendarz_().createEvent('Korepetycje: ' + uczen.nazwa, od, new Date(termin.koniec),
    { description: 'Rezerwacja ze strony Kalendarz PUŚ.' });
  wydarzenie.setTag('uczen', uczen.klucz);

  const mail = mail_('Nowa rezerwacja: ' + uczen.nazwa + ', ' + data_(od),
    uczen.nazwa + ' rezerwuje zajęcia.\n\nTermin: ' + data_(od) + '\nDługość: ' + dane.dlugosc + ' min');
  return { ok: true, start: od.toISOString(), powiadomiono: mail };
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

  const oplata = opisOplaty_(procent, (wydarzenie.getEndTime().getTime() - start.getTime()) / 60000);
  if (procent > 0) {
    // Ślad do rozliczenia; nie zajmuje terminu (patrz blokuje_).
    const slad = kalendarz_().createEvent('ODWOŁANE (' + procent + '% stawki): ' + uczen.nazwa,
      start, new Date(wydarzenie.getEndTime().getTime()),
      { description: 'Rezygnacja: ' + data_(teraz) + '. Do zapłaty: ' + oplata + '.' });
    slad.setTag('status', 'odwolane');
  }
  wydarzenie.deleteEvent(); // przy stałych zajęciach usuwa tylko ten jeden termin

  const mail = mail_('Rezygnacja: ' + uczen.nazwa + ', ' + data_(start),
    uczen.nazwa + ' rezygnuje z zajęć.\n\nTermin zajęć: ' + data_(start) +
    '\nRezygnacja złożona: ' + data_(teraz) + '\nOpłata: ' + oplata);
  return { ok: true, start: start.toISOString(), procent: procent, powiadomiono: mail };
}

function opisOplaty_(procent, minuty) {
  if (procent === 0) return 'brak (co najmniej 12 godzin przed zajęciami)';
  const stawka = USTAWIENIA.STAWKA_ZL[minuty];
  const kwota = stawka
    ? ', czyli ' + String(stawka * procent / 100).replace('.', ',') + ' zł' : '';
  return (procent === 50 ? 'połowa stawki' : 'cała stawka') + kwota;
}

// --------------------------------- terminy --------------------------------

/** Dni, w które można rezerwować, z godzinami pracy w minutach od północy. */
function dni_() {
  const dzis = Utilities.formatDate(new Date(), STREFA, 'yyyy-MM-dd');
  const dni = [];
  for (let i = 0; i <= USTAWIENIA.DNI_NAPRZOD; i++) {
    const dzien = new Date(Date.parse(dzis + 'T12:00:00Z') + i * 24 * GODZINA);
    dni.push({
      data: dzien.toISOString().slice(0, 10),
      zakresy: (USTAWIENIA.GODZINY[DNI[dzien.getUTCDay()]] || []).map(function (z) { return z.split('-').map(minuty_); }),
    });
  }
  return dni;
}

function chwila_(data, minuty) {
  return Utilities.parseDate(data + ' ' + zegar_(minuty), STREFA, 'yyyy-MM-dd HH:mm').getTime();
}

function najwczesniej_() {
  return Date.now() + USTAWIENIA.MIN_GODZIN_PRZED * GODZINA;
}

/** Godziny pracy i zajęte odcinki. Nie zdradza, kto i czym zajął czas ani co jest poza godzinami pracy. */
function terminy_() {
  const dni = dni_();
  const od = chwila_(dni[0].data, 0);
  const zajete = kalendarz_()
    .getEvents(new Date(od), new Date(od + (USTAWIENIA.DNI_NAPRZOD + 2) * 24 * GODZINA))
    .filter(blokuje_)
    .map(function (w) { return [w.getStartTime().getTime(), w.getEndTime().getTime()]; });
  const odcinki = [];
  dni.forEach(function (d) {
    d.zakresy.forEach(function (z) {
      const a = chwila_(d.data, z[0]);
      const b = chwila_(d.data, z[1]);
      zajete.forEach(function (x) {
        if (x[0] < b && x[1] > a) {
          odcinki.push({ start: new Date(Math.max(x[0], a)).toISOString(), koniec: new Date(Math.min(x[1], b)).toISOString() });
        }
      });
    });
  });
  return { dni: dni, zajete: odcinki, najwczesniej: new Date(najwczesniej_()).toISOString() };
}

/** Sprawdza termin wybrany przez ucznia. Zwraca początek i koniec w milisekundach. */
function sprawdzTermin_(dane) {
  const minuty = dlugosc_(dane.dlugosc);
  if (!/^([01]\d|2[0-3]):[0-5][05]$/.test(dane.godzina)) odmowa_('Wybierz godzinę i minuty.');
  const start = minuty_(dane.godzina);
  const dzien = dni_().filter(function (d) { return d.data === dane.data; })[0];
  const wGodzinach = dzien && dzien.zakresy.some(function (z) { return start >= z[0] && start + minuty <= z[1]; });
  if (!wGodzinach) odmowa_('Te zajęcia wypadają poza godzinami pracy. Wybierz inny termin.');
  const od = chwila_(dane.data, start);
  const koniec = od + minuty * 60000;
  if (od < najwczesniej_()) {
    odmowa_('Na ten termin jest już za późno. Zajęcia można zarezerwować najpóźniej ' + USTAWIENIA.MIN_GODZIN_PRZED + ' godziny wcześniej.');
  }
  const nachodzi = kalendarz_().getEvents(new Date(od), new Date(koniec)).some(function (w) {
    return blokuje_(w) && w.getStartTime().getTime() < koniec && w.getEndTime().getTime() > od;
  });
  if (nachodzi) {
    odmowa_('Ten termin jest już zajęty. Wybierz inny.');
  }
  return { od: od, koniec: koniec };
}

/** Czy wydarzenie z kalendarza zajmuje termin. */
function blokuje_(w) {
  if (w.getTag('status') === 'odwolane') return false;
  // Całodniowe (np. urodziny) nie blokują, chyba że w nazwie jest urlop, wolne, nieobecność lub zajęte.
  if (w.isAllDayEvent()) return /urlop|wolne|nieobecn|zajęt/i.test(w.getTitle());
  return true;
}

/** Wszystkie przyszłe zajęcia uczniów: pojedyncze (tag) i stałe (lista serii). */
function zajecia_() {
  const teraz = new Date();
  const stale = stale_();
  return kalendarz_()
    .getEvents(teraz, new Date(teraz.getTime() + (USTAWIENIA.DNI_NAPRZOD + 2) * 24 * GODZINA))
    .filter(function (w) { return w.getStartTime().getTime() > teraz.getTime() && w.getTag('status') !== 'odwolane'; })
    .map(function (w) {
      const s = stale[w.getId()];
      return {
        wydarzenie: w, stale: s ? CO_ILE[s.co] : '',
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
      return { id: id, nazwa: stale[id].nazwa, od: stale[id].dataOd, godzina: stale[id].godzina,
        minuty: stale[id].dlugosc / 60000, co: CO_ILE[stale[id].co] };
    }),
  };
}

/** Lista stałych zajęć: id serii -> { nazwa, klucz, dataOd, godzina, co }. */
function stale_() {
  const wszystkie = PropertiesService.getScriptProperties().getProperties();
  const wynik = {};
  Object.keys(wszystkie).forEach(function (k) {
    if (k.indexOf('stale:') === 0) wynik[k.slice(6)] = JSON.parse(wszystkie[k]);
  });
  return wynik;
}

/**
 * Termin nr k serii (k = 0, 1, 2…). pierwszyDzien: 'RRRR-MM-DD'.
 * Co miesiąc = ten sam z kolei dzień tygodnia, np. zawsze drugi czwartek miesiąca.
 */
function terminSerii_(pierwszyDzien, godzina, co, k) {
  const baza = new Date(pierwszyDzien + 'T12:00:00Z');
  let dzien;
  if (co === 'miesiac') {
    dzien = new Date(Date.UTC(baza.getUTCFullYear(), baza.getUTCMonth() + k, 1, 12));
    const doDnia = (baza.getUTCDay() - dzien.getUTCDay() + 7) % 7;
    dzien.setUTCDate(1 + doDnia + 7 * ktoryTydzien_(baza));
  } else {
    dzien = new Date(baza.getTime() + k * Number(co) * 7 * 24 * GODZINA);
  }
  return Utilities.parseDate(dzien.toISOString().slice(0, 10) + ' ' + godzina, STREFA, 'yyyy-MM-dd HH:mm').getTime();
}

/** 0 = dni 1-7 miesiąca, 1 = dni 8-14 itd. */
function ktoryTydzien_(d) {
  return Math.floor((d.getUTCDate() - 1) / 7);
}

/** Reguła powtarzania dla Kalendarza Google, zgodna z terminSerii_. */
function powtarzanie_(pierwszyDzien, co, doKiedy) {
  const powtarzanie = CalendarApp.newRecurrence();
  let regula;
  if (co === 'miesiac') {
    const baza = new Date(pierwszyDzien + 'T12:00:00Z');
    const W = CalendarApp.Weekday;
    const start = 7 * ktoryTydzien_(baza) + 1;
    regula = powtarzanie.addMonthlyRule()
      .onlyOnMonthDays([0, 1, 2, 3, 4, 5, 6].map(function (i) { return start + i; }))
      .onlyOnWeekday([W.SUNDAY, W.MONDAY, W.TUESDAY, W.WEDNESDAY, W.THURSDAY, W.FRIDAY, W.SATURDAY][baza.getUTCDay()]);
  } else {
    regula = powtarzanie.addWeeklyRule().interval(Number(co));
  }
  if (doKiedy) regula.until(doKiedy);
  powtarzanie.setTimeZone(STREFA);
  return powtarzanie;
}

/** Stałe zajęcia bez daty końcowej. data: pierwsze zajęcia, co: klucz z CO_ILE. */
function dodajStale_(dane) {
  const imie = String(dane.imie || '').trim();
  if (!/^\p{L}[\p{L} '’-]{0,29}$/u.test(imie)) odmowa_('Wpisz imię ucznia.');
  const uczen = uczen_({ nazwisko: dane.nazwisko, inicjal: imie.charAt(0) });
  const nazwa = ladnie_(dane.nazwisko) + ' ' + ladnie_(imie);
  const co = String(dane.co);
  if (!CO_ILE[co]) odmowa_('Wybierz, jak często mają być zajęcia.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dane.data) || isNaN(Date.parse(dane.data)) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(dane.godzina)) odmowa_('Wybierz datę i godzinę pierwszych zajęć.');
  if (co === 'miesiac' && Number(dane.data.slice(8)) > 28) {
    odmowa_('Przy zajęciach co miesiąc wybierz pierwszą datę między 1. a 28. dniem miesiąca, bo później taki dzień nie wypada w każdym miesiącu.');
  }

  const teraz = new Date();
  const terminy = [0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { return terminSerii_(dane.data, dane.godzina, co, k); });
  if (terminy[0] <= teraz.getTime()) odmowa_('Pierwsze zajęcia muszą być w przyszłości.');
  if (terminy[0] > teraz.getTime() + 366 * 24 * GODZINA) odmowa_('Pierwsze zajęcia mogą być najdalej za rok.');

  // Sprawdź 8 pierwszych terminów
  const dlugosc = dlugosc_(dane.dlugosc) * 60000;
  const zajete = kalendarz_().getEvents(new Date(terminy[0]), new Date(terminy[7] + dlugosc)).filter(blokuje_);
  const kolizja = function (od) {
    return zajete.filter(function (w) {
      return w.getStartTime().getTime() < od + dlugosc && w.getEndTime().getTime() > od;
    })[0];
  };
  const kolizje = terminy.filter(kolizja);
  if (kolizje.length === terminy.length) odmowa_('Wszystkie 8 pierwszych terminów jest zajętych. Wybierz inny dzień lub godzinę.');
  if (kolizje.length && !dane.pomin) {
    return { ok: true, kolizje: kolizje.map(function (od) {
      return { start: new Date(od).toISOString(), co: kolizja(od).getTitle() };
    }) };
  }

  const pierwszy = terminy.filter(function (od) { return !kolizja(od); })[0];
  const dataOd = Utilities.formatDate(new Date(pierwszy), STREFA, 'yyyy-MM-dd');
  const powtarzanie = powtarzanie_(dataOd, co);
  kolizje.filter(function (od) { return od > pierwszy; })
    .forEach(function (od) { powtarzanie.addDateExclusion(new Date(od)); });
  const seria = kalendarz_().createEventSeries('Korepetycje: ' + nazwa, new Date(pierwszy), new Date(pierwszy + dlugosc),
    powtarzanie, { description: 'Stałe zajęcia ' + CO_ILE[co] + '. Dodane w panelu Kalendarza PUŚ.' });
  PropertiesService.getScriptProperties().setProperty('stale:' + seria.getId(), JSON.stringify(
    { nazwa: nazwa, klucz: uczen.klucz, dataOd: dataOd, godzina: dane.godzina, co: co, dlugosc: dlugosc }));
  return { ok: true, nazwa: nazwa, start: new Date(pierwszy).toISOString() };
}

/** Kończy serię od teraz. Zajęcia, które już były, zostają w kalendarzu. */
function zakonczStale_(id) {
  const wpis = stale_()[id];
  if (!wpis) odmowa_('Te stałe zajęcia są już zakończone.');
  const seria = kalendarz_().getEventSeriesById(id);
  const teraz = new Date();
  const pierwszy = terminSerii_(wpis.dataOd, wpis.godzina, wpis.co, 0);
  if (seria && pierwszy > teraz.getTime()) {
    seria.deleteEventSeries();
  } else if (seria) {
    const odbyte = kalendarz_().getEvents(new Date(pierwszy), teraz)
      .filter(function (w) { return w.getId() === id; })
      .map(function (w) { return w.getStartTime().getTime(); });
    const powtarzanie = powtarzanie_(wpis.dataOd, wpis.co, teraz);
    // Odwołane terminy nie mogą wrócić do kalendarza.
    for (let k = 0; ; k++) {
      const od = terminSerii_(wpis.dataOd, wpis.godzina, wpis.co, k);
      if (od > teraz.getTime()) break;
      if (odbyte.indexOf(od) < 0) powtarzanie.addDateExclusion(new Date(od));
    }
    seria.setRecurrence(powtarzanie, new Date(pierwszy), new Date(pierwszy + wpis.dlugosc));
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
  return { dlugosci: USTAWIENIA.DLUGOSCI, stawka: USTAWIENIA.STAWKA_ZL };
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

function dlugosc_(minuty) {
  if (USTAWIENIA.DLUGOSCI.indexOf(minuty) < 0) odmowa_('Wybierz długość zajęć.');
  return minuty;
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
