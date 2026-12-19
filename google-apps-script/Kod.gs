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
  DNI_NAPRZOD: 30,            // na ile dni do przodu uczeń widzi kalendarz

  EMAIL: '',                  // puste = adres konta Google, na którym działa skrypt
  ID_KALENDARZA: '',          // puste = główny kalendarz tego konta
};
// ==========================================================================

const STREFA = 'Europe/Warsaw';
const GODZINA = 3600 * 1000;
const CO_ILE = { raz: 'jednorazowo', '1': 'co tydzień', '2': 'co 2 tygodnie', '3': 'co 3 tygodnie', miesiac: 'co miesiąc' };
const DNI = ['niedziela', 'poniedzialek', 'wtorek', 'sroda', 'czwartek', 'piatek', 'sobota'];

/** Uruchom raz ręcznie: nadaje uprawnienia i wysyła mail próbny. */
function testuj() {
  const zajete = terminy_().zajete.length;
  MailApp.sendEmail(email_(), 'Kalendarz PUŚ działa',
    'Połączenie z Kalendarzem Google działa. Zajętych terminów w najbliższych tygodniach: ' + zajete + '.');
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
      case 'terminy':   return Object.assign({ ok: true }, terminy_());
      case 'moje':      return { ok: true, zajecia: moje_(uczen_(dane)) };
      case 'odwolaj':   return zBlokada_(function () { return odwolaj_(uczen_(dane), dane); });
      // Panel korepetytora: wszystko za PIN-em
      case 'panel':     return zPinem_(dane, panel_);
      case 'dodaj':        return zPinem_(dane, function () { return dodaj_(dane); });
      case 'usunTermin':   return zPinem_(dane, function () { return usunTermin_(dane.id); });
      case 'cena':         return zPinem_(dane, function () { return zmienCene_(dane.klucz, dane.cena); });
      case 'podsumowanie': return zPinem_(dane, function () { return podsumowanie_(dane.miesiac); });
      case 'zakonczStale': return zPinem_(dane, function () { return zakonczStale_(dane.id); });
      default:          return odmowa_('Nieznane polecenie.');
    }
  } catch (blad) {
    if (blad && blad.dlaUcznia) return { ok: false, blad: blad.message };
    throw blad;
  }
}

// -------------------------------- rezygnacja ------------------------------

/** Ile procent stawki kosztuje rezygnacja w tej chwili. */
function procentOplaty_(start, teraz) {
  const zostalo = start.getTime() - teraz.getTime();
  if (zostalo < 6 * GODZINA) return 100;
  if (zostalo < 12 * GODZINA) return 50;
  return 0;
}

function odwolaj_(uczen, dane) {
  const teraz = new Date();
  const z = zajecia_().filter(function (x) { return x.klucz === uczen.klucz && idTerminu_(x.wydarzenie) === dane.id; })[0];
  if (!z) odmowa_('Nie znaleziono tych zajęć. Mogły się już zacząć albo zostały odwołane.');

  const start = new Date(z.wydarzenie.getStartTime().getTime());
  const procent = procentOplaty_(start, teraz);
  // Uczeń musi widzieć aktualną cenę i opłatę, zanim potwierdzi.
  if (procent !== dane.procent || z.cena !== dane.cena) {
    odmowa_('Opłata za rezygnację zmieniła się. Otwórz odwoływanie jeszcze raz i sprawdź kwotę.');
  }

  const oplata = Math.round(z.cena * procent) / 100;
  const opis = procent ? zl_(oplata) + (procent === 50 ? ' (połowa ceny)' : ' (cała cena)') : 'brak';
  zapiszOdwolanie_(z, procent, oplata, 'Odwołane przez ucznia ' + data_(teraz) + '. Do zapłaty: ' + opis + '.');

  const mail = mail_('Rezygnacja: ' + z.nazwa + ', ' + data_(start),
    z.nazwa + ' rezygnuje z zajęć.\n\nTermin zajęć: ' + data_(start) +
    '\nRezygnacja złożona: ' + data_(teraz) + '\nCena zajęć: ' + zl_(z.cena) + '\nDo zapłaty: ' + opis);
  return { ok: true, procent: procent, oplata: oplata, powiadomiono: mail };
}

/** Zamienia zajęcia na wpis „ODWOŁANE”. Nie zajmuje on terminu, a liczy się w podsumowaniu miesiąca. */
function zapiszOdwolanie_(z, procent, oplata, opis) {
  const w = z.wydarzenie;
  const slad = kalendarz_().createEvent('ODWOŁANE' + (procent ? ' (' + procent + '%)' : '') + ': ' + z.nazwa,
    new Date(w.getStartTime().getTime()), new Date(w.getEndTime().getTime()), { description: opis });
  slad.setTag('status', 'odwolane');
  slad.setTag('uczen', z.klucz);
  slad.setTag('oplata', String(oplata));
  slad.setColor('8'); // szary
  w.deleteEvent(); // przy stałych zajęciach usuwa tylko ten jeden termin
}

function zl_(kwota) {
  return String(kwota).replace('.', ',') + ' zł';
}

// --------------------------------- terminy --------------------------------

/** Pełne tygodnie od bieżącego, z godzinami pracy w minutach od północy. */
function dni_() {
  const dzis = new Date(Utilities.formatDate(new Date(), STREFA, 'yyyy-MM-dd') + 'T12:00:00Z');
  const odPoniedzialku = (dzis.getUTCDay() + 6) % 7;
  const ile = Math.ceil((odPoniedzialku + USTAWIENIA.DNI_NAPRZOD + 1) / 7) * 7;
  const dni = [];
  for (let i = 0; i < ile; i++) {
    const dzien = new Date(dzis.getTime() + (i - odPoniedzialku) * 24 * GODZINA);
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

/** Godziny pracy i zajęte odcinki. Nie zdradza, kto i czym zajął czas ani co jest poza godzinami pracy. */
function terminy_() {
  const dni = dni_();
  const od = chwila_(dni[0].data, 0);
  const zajete = kalendarz_()
    .getEvents(new Date(od), new Date(od + (dni.length + 1) * 24 * GODZINA))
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
  return { dni: dni, zajete: odcinki };
}

/** Czy wydarzenie z kalendarza zajmuje termin. */
function blokuje_(w) {
  if (w.getTag('status') === 'odwolane') return false;
  // Całodniowe (np. urodziny) nie blokują, chyba że w nazwie jest urlop, wolne, nieobecność lub zajęte.
  if (w.isAllDayEvent()) return /urlop|wolne|nieobecn|zajęt/i.test(w.getTitle());
  return true;
}

/** Nieodwołane zajęcia uczniów z podanego czasu: pojedyncze (tag) i stałe (lista serii). */
function zajeciaMiedzy_(od, doKiedy) {
  const stale = stale_();
  const uczniowie = uczniowie_();
  return kalendarz_().getEvents(od, doKiedy)
    .filter(function (w) { return w.getStartTime().getTime() >= od.getTime() && w.getTag('status') !== 'odwolane'; })
    .map(function (w) {
      const s = stale[w.getId()];
      const klucz = s ? s.klucz : w.getTag('uczen');
      const u = uczniowie[klucz];
      return u && { wydarzenie: w, stale: s ? CO_ILE[s.co] : '', klucz: klucz, nazwa: u.nazwa, cena: cenaZDnia_(u, w.getStartTime()) };
    })
    .filter(Boolean);
}

/** Przyszłe zajęcia, które widać na stronie. */
function zajecia_() {
  const teraz = new Date();
  return zajeciaMiedzy_(teraz, new Date(teraz.getTime() + (USTAWIENIA.DNI_NAPRZOD + 2) * 24 * GODZINA))
    .filter(function (z) { return z.wydarzenie.getStartTime().getTime() > teraz.getTime(); });
}

/** Wszystkie terminy jednej serii mają w Google to samo id, stąd dodana godzina. */
function idTerminu_(w) {
  return w.getId() + '|' + w.getStartTime().getTime();
}

function doWyslania_(z) {
  return {
    id: idTerminu_(z.wydarzenie),
    start: new Date(z.wydarzenie.getStartTime().getTime()).toISOString(),
    koniec: new Date(z.wydarzenie.getEndTime().getTime()).toISOString(),
    stale: z.stale, cena: z.cena,
  };
}

function moje_(uczen) {
  return zajecia_().filter(function (z) { return z.klucz === uczen.klucz; }).map(doWyslania_);
}

// ------------------------------ uczniowie i ceny --------------------------

/** klucz -> { nazwa, ceny: [{ od: 'RRRR-MM-DD', cena }] }. Historia cen, żeby podwyżka nie zmieniała minionych miesięcy. */
function uczniowie_() {
  return zapisane_('uczen:');
}

function cenaZDnia_(u, chwila) {
  const dzien = Utilities.formatDate(new Date(chwila.getTime()), STREFA, 'yyyy-MM-dd');
  return u.ceny.filter(function (c) { return c.od <= dzien; }).pop().cena;
}

/** Nowa cena obowiązuje od dzisiejszych zajęć. */
function ustawCene_(klucz, nazwa, cena) {
  const u = uczniowie_()[klucz] || { nazwa: nazwa, ceny: [] };
  const ostatnia = u.ceny[u.ceny.length - 1];
  if (ostatnia && ostatnia.cena === cena) return;
  const dzis = Utilities.formatDate(new Date(), STREFA, 'yyyy-MM-dd');
  u.ceny = u.ceny.filter(function (c) { return c.od !== dzis; });
  u.ceny.push({ od: u.ceny.length ? dzis : '0000-00-00', cena: cena });
  PropertiesService.getScriptProperties().setProperty('uczen:' + klucz, JSON.stringify(u));
}

function zmienCene_(klucz, cena) {
  if (!uczniowie_()[klucz]) odmowa_('Nie znaleziono tego ucznia.');
  ustawCene_(klucz, '', cena_(cena));
  return { ok: true };
}

function cena_(cena) {
  if (typeof cena !== 'number' || !(cena >= 0 && cena <= 10000)) odmowa_('Wpisz cenę zajęć w złotych.');
  return Math.round(cena * 100) / 100;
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
  const uczniowie = uczniowie_();
  return {
    ok: true,
    zajecia: zajecia_().map(function (z) { return Object.assign(doWyslania_(z), { nazwa: z.nazwa }); }),
    stale: Object.keys(stale).filter(function (id) { return !stale[id].zakonczone; }).map(function (id) {
      return { id: id, nazwa: uczniowie[stale[id].klucz].nazwa, od: stale[id].dataOd, godzina: stale[id].godzina,
        minuty: stale[id].dlugosc / 60000, co: CO_ILE[stale[id].co] };
    }),
    uczniowie: Object.keys(uczniowie).map(function (k) {
      return { klucz: k, nazwa: uczniowie[k].nazwa, cena: uczniowie[k].ceny[uczniowie[k].ceny.length - 1].cena };
    }),
  };
}

/** Godziny i zarobek z miesiąca 'RRRR-MM', osobno dla każdego ucznia. */
function podsumowanie_(miesiac) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(miesiac)) odmowa_('Wybierz miesiąc.');
  const rok = Number(miesiac.slice(0, 4));
  const nr = Number(miesiac.slice(5));
  const nastepny = nr === 12 ? (rok + 1) + '-01' : rok + '-' + ('0' + (nr + 1)).slice(-2);
  const od = new Date(chwila_(miesiac + '-01', 0));
  const doKiedy = new Date(chwila_(nastepny + '-01', 0));
  const teraz = Date.now();
  const uczniowie = uczniowie_();
  const wynik = {};
  const wiersz = function (klucz) {
    return wynik[klucz] = wynik[klucz] || { nazwa: uczniowie[klucz].nazwa,
      lekcje: 0, minuty: 0, zarobek: 0, odwolane: 0, odwolaneMinuty: 0, oplaty: 0, planMinuty: 0, planKwota: 0 };
  };
  const minuty = function (w) { return (w.getEndTime().getTime() - w.getStartTime().getTime()) / 60000; };

  zajeciaMiedzy_(od, doKiedy).forEach(function (z) {
    const u = wiersz(z.klucz);
    if (z.wydarzenie.getEndTime().getTime() <= teraz) {
      u.lekcje += 1;
      u.minuty += minuty(z.wydarzenie);
      u.zarobek += z.cena;
    } else {
      u.planMinuty += minuty(z.wydarzenie);
      u.planKwota += z.cena;
    }
  });
  kalendarz_().getEvents(od, doKiedy).forEach(function (w) {
    const klucz = w.getTag('uczen');
    if (w.getTag('status') !== 'odwolane' || !uczniowie[klucz] || w.getStartTime().getTime() < od.getTime()) return;
    const u = wiersz(klucz);
    u.odwolane += 1;
    u.odwolaneMinuty += minuty(w);
    u.oplaty += Number(w.getTag('oplata')) || 0;
  });
  return { ok: true, uczniowie: Object.keys(wynik).map(function (k) { return wynik[k]; }) };
}

/** Korepetytor odwołuje jeden termin: uczeń nic nie płaci. */
function usunTermin_(id) {
  const z = zajecia_().filter(function (x) { return idTerminu_(x.wydarzenie) === id; })[0];
  if (!z) odmowa_('Nie znaleziono tych zajęć. Mogły się już zacząć albo zostały odwołane.');
  zapiszOdwolanie_(z, 0, 0, 'Odwołane przez korepetytora ' + data_(new Date()) + '. Bez opłaty.');
  return { ok: true };
}

/** Lista stałych zajęć: id serii -> { klucz, dataOd, godzina, co, dlugosc, zakonczone }. */
function stale_() {
  return zapisane_('stale:');
}

/** Wpisy z pamięci skryptu, których nazwa zaczyna się od podanego początku. */
function zapisane_(poczatek) {
  const wszystkie = PropertiesService.getScriptProperties().getProperties();
  const wynik = {};
  Object.keys(wszystkie).forEach(function (k) {
    if (k.indexOf(poczatek) === 0) wynik[k.slice(poczatek.length)] = JSON.parse(wszystkie[k]);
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

/** Zajęcia jednorazowe albo stałe (bez daty końcowej). data: pierwsze zajęcia, co: klucz z CO_ILE. */
function dodaj_(dane) {
  const imie = String(dane.imie || '').trim();
  if (!/^\p{L}[\p{L} '’-]{0,29}$/u.test(imie)) odmowa_('Wpisz imię ucznia.');
  const uczen = uczen_({ nazwisko: dane.nazwisko, inicjal: imie.charAt(0) });
  const nazwa = ladnie_(dane.nazwisko) + ' ' + ladnie_(imie);
  const cena = cena_(dane.cena);
  const znany = uczniowie_()[uczen.klucz];
  if (znany && znany.nazwa !== nazwa) {
    odmowa_('Masz już ucznia ' + znany.nazwa + ', a strona rozpoznaje uczniów po nazwisku i pierwszej literze imienia. ' +
      'Jeśli to ta sama osoba, wpisz imię tak samo. Jeśli inna, dopisz coś do nazwiska, np. „' + ladnie_(dane.nazwisko) + ' Młodszy”.');
  }
  const co = String(dane.co);
  if (!CO_ILE[co]) odmowa_('Wybierz, jak często mają być zajęcia.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dane.data) || isNaN(Date.parse(dane.data)) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(dane.godzina)) odmowa_('Wybierz datę i godzinę pierwszych zajęć.');
  if (co === 'miesiac' && Number(dane.data.slice(8)) > 28) {
    odmowa_('Przy zajęciach co miesiąc wybierz pierwszą datę między 1. a 28. dniem miesiąca, bo później taki dzień nie wypada w każdym miesiącu.');
  }

  const teraz = new Date();
  const terminy = (co === 'raz' ? [0] : [0, 1, 2, 3, 4, 5, 6, 7]).map(function (k) { return terminSerii_(dane.data, dane.godzina, co === 'raz' ? '1' : co, k); });
  if (terminy[0] <= teraz.getTime()) odmowa_('Pierwsze zajęcia muszą być w przyszłości.');
  if (terminy[0] > teraz.getTime() + 366 * 24 * GODZINA) odmowa_('Pierwsze zajęcia mogą być najdalej za rok.');

  // Sprawdź 8 pierwszych terminów
  const dlugosc = dlugosc_(dane.dlugosc) * 60000;
  const zajete = kalendarz_().getEvents(new Date(terminy[0]), new Date(terminy[terminy.length - 1] + dlugosc)).filter(blokuje_);
  const kolizja = function (od) {
    return zajete.filter(function (w) {
      return w.getStartTime().getTime() < od + dlugosc && w.getEndTime().getTime() > od;
    })[0];
  };
  const kolizje = terminy.filter(kolizja);
  if (co === 'raz' && kolizje.length) odmowa_('W tym czasie masz już w kalendarzu: ' + kolizja(terminy[0]).getTitle() + '.');
  if (kolizje.length === terminy.length) odmowa_('Wszystkie 8 pierwszych terminów jest zajętych. Wybierz inny dzień lub godzinę.');
  if (kolizje.length && !dane.pomin) {
    return { ok: true, kolizje: kolizje.map(function (od) {
      return { start: new Date(od).toISOString(), co: kolizja(od).getTitle() };
    }) };
  }

  const pierwszy = terminy.filter(function (od) { return !kolizja(od); })[0];
  ustawCene_(uczen.klucz, nazwa, cena);
  if (co === 'raz') {
    kalendarz_().createEvent('Korepetycje: ' + nazwa, new Date(pierwszy), new Date(pierwszy + dlugosc),
      { description: 'Dodane w panelu Kalendarza PUŚ.' }).setTag('uczen', uczen.klucz);
    return { ok: true, nazwa: nazwa, start: new Date(pierwszy).toISOString() };
  }
  const dataOd = Utilities.formatDate(new Date(pierwszy), STREFA, 'yyyy-MM-dd');
  const powtarzanie = powtarzanie_(dataOd, co);
  kolizje.filter(function (od) { return od > pierwszy; })
    .forEach(function (od) { powtarzanie.addDateExclusion(new Date(od)); });
  const seria = kalendarz_().createEventSeries('Korepetycje: ' + nazwa, new Date(pierwszy), new Date(pierwszy + dlugosc),
    powtarzanie, { description: 'Stałe zajęcia ' + CO_ILE[co] + '. Dodane w panelu Kalendarza PUŚ.' });
  PropertiesService.getScriptProperties().setProperty('stale:' + seria.getId(), JSON.stringify(
    { klucz: uczen.klucz, dataOd: dataOd, godzina: dane.godzina, co: co, dlugosc: dlugosc }));
  return { ok: true, nazwa: nazwa, start: new Date(pierwszy).toISOString() };
}

/** Kończy serię od teraz. Zajęcia, które już były, zostają w kalendarzu. */
function zakonczStale_(id) {
  const wpis = stale_()[id];
  if (!wpis || wpis.zakonczone) odmowa_('Te stałe zajęcia są już zakończone.');
  const seria = kalendarz_().getEventSeriesById(id);
  const teraz = new Date();
  const pierwszy = terminSerii_(wpis.dataOd, wpis.godzina, wpis.co, 0);
  if (seria && pierwszy > teraz.getTime()) {
    seria.deleteEventSeries();
    PropertiesService.getScriptProperties().deleteProperty('stale:' + id);
    return { ok: true };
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
  // Wpis zostaje, żeby odbyte zajęcia nadal liczyły się w podsumowaniu.
  wpis.zakonczone = true;
  PropertiesService.getScriptProperties().setProperty('stale:' + id, JSON.stringify(wpis));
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

/** Dwie zmiany w tej samej chwili nie wejdą sobie w drogę. */
function zBlokada_(zadanie) {
  const blokada = LockService.getScriptLock();
  if (!blokada.tryLock(15000)) odmowa_('Ktoś właśnie zmienia kalendarz. Spróbuj ponownie za chwilę.');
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
