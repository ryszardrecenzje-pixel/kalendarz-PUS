// Tryb pokazowy: uruchamia prawdziwy Kod.gs na udawanym kalendarzu w pamięci przeglądarki.
window.uruchomPokaz = async function () {
  const STREFA = 'Europe/Warsaw';
  const czesci = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: STREFA, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const Utilities = {
    formatDate(d, _, wzor) {
      const c = czesci(d);
      return wzor.replace('yyyy', c.year).replace('MM', c.month).replace('dd', c.day)
        .replace('HH', c.hour).replace('mm', c.minute);
    },
    parseDate(tekst) {
      const naiwnie = Date.parse(tekst.replace(' ', 'T') + ':00Z');
      const c = czesci(new Date(naiwnie));
      const tam = Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second);
      return new Date(naiwnie - (tam - naiwnie));
    },
  };

  const wydarzenia = [];
  const maile = [];
  let numer = 0;
  const utworz = (tytul, od, doKiedy, opcje = {}) => {
    const tagi = {};
    const w = {
      id: 'pokaz-' + (++numer), tytul, opis: opcje.description || '',
      getId: () => w.id, getTitle: () => w.tytul, setTitle: (t) => { w.tytul = t; },
      setDescription: (t) => { w.opis = t; }, setColor() {},
      getStartTime: () => od, getEndTime: () => doKiedy, isAllDayEvent: () => !!opcje.calodniowe,
      getTag: (k) => tagi[k] ?? null, setTag: (k, v) => { tagi[k] = v; },
      deleteEvent: () => { wydarzenia.splice(wydarzenia.indexOf(w), 1); },
    };
    wydarzenia.push(w);
    return w;
  };
  // Seria: osobne terminy z tym samym id na rok do przodu, jak w Google.
  const rozwin = (seria, p, od, doKiedy) => {
    for (let i = wydarzenia.length - 1; i >= 0; i--) if (wydarzenia[i].id === seria.id) wydarzenia.splice(i, 1);
    const godzina = Utilities.formatDate(od, STREFA, 'HH:mm');
    const dzien = Date.parse(Utilities.formatDate(od, STREFA, 'yyyy-MM-dd'));
    for (let d = 0; d < 366; d++) {
      const data = new Date(dzien + d * 864e5);
      const pasuje = p.dniMies ? p.dniMies.includes(data.getUTCDate()) && data.getUTCDay() === p.dzienTyg
        : d % (7 * p.coIle) === 0;
      if (!pasuje) continue;
      const start = Utilities.parseDate(data.toISOString().slice(0, 10) + ' ' + godzina);
      if ((p.koniec && start > p.koniec) || p.bez.includes(+start)) continue;
      utworz(seria.tytul, start, new Date(+start + (doKiedy - od))).id = seria.id;
    }
  };
  const serie = {};
  const Weekday = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 };
  const newRecurrence = () => {
    const p = { bez: [], koniec: null, coIle: 1 };
    const regula = {
      interval: (n) => { p.coIle = n; return regula; },
      onlyOnMonthDays: (dni) => { p.dniMies = dni; return regula; },
      onlyOnWeekday: (d) => { p.dzienTyg = d; return regula; },
      until: (d) => { p.koniec = d; return regula; },
    };
    return Object.assign(p, {
      addWeeklyRule: () => regula, addMonthlyRule: () => regula,
      setTimeZone() {}, addDateExclusion: (d) => p.bez.push(+d),
    });
  };
  const kalendarz = {
    createEventSeries(tytul, od, doKiedy, p) {
      const s = {
        id: 'seria-' + (++numer), tytul, getId: () => s.id,
        setRecurrence: (p2, a, b) => rozwin(s, p2, a, b),
        deleteEventSeries: () => rozwin(s, { bez: [], koniec: new Date(0), coIle: 1 }, od, doKiedy),
      };
      serie[s.id] = s;
      rozwin(s, p, od, doKiedy);
      return s;
    },
    getEventSeriesById: (id) => serie[id] || null,
    createEvent: utworz,
    getEvents: (a, b) => wydarzenia.filter((w) => w.getStartTime() < b && w.getEndTime() > a)
      .sort((x, y) => x.getStartTime() - y.getStartTime()),
  };

  const wlasciwosci = {}, pamiec = {};
  const kod = (await (await fetch('google-apps-script/Kod.gs?v=8')).text()).replace("PIN: ''", "PIN: 'pokaz'");
  // Zegar, który można cofnąć, żeby pokaz miał też minione zajęcia.
  let cofnietyCzas = null;
  const teraz = () => cofnietyCzas ?? Date.now();
  class Zegar extends Date {
    constructor(...a) { if (a.length) super(...a); else super(teraz()); }
    static now() { return teraz(); }
  }
  const obsluz = new Function('Date', 'CalendarApp', 'MailApp', 'Session', 'LockService', 'Utilities', 'PropertiesService', 'CacheService',
    kod + '\nreturn obsluz_;')(
    Zegar,
    { getDefaultCalendar: () => kalendarz, newRecurrence, Weekday },
    { sendEmail: (komu, temat, tresc) => maile.push({ komu, temat, tresc }) },
    { getEffectiveUser: () => ({ getEmail: () => 'korepetytor@example.com' }) },
    { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities,
    { getScriptProperties: () => ({
      getProperties: () => ({ ...wlasciwosci }),
      setProperty: (k, v) => { wlasciwosci[k] = v; }, deleteProperty: (k) => { delete wlasciwosci[k]; },
    }) },
    { getScriptCache: () => ({
      get: (k) => pamiec[k] ?? null, put: (k, v) => { pamiec[k] = v; }, remove: (k) => { delete pamiec[k]; },
    }) });

  // 30 zmyślonych uczniów: nazwisko, imię, dzień (1 = poniedziałek), godzina, minuty, co ile.
  const uczniowie = [
    ['Nowak', 'Tomek', 4, '17:00', 60, '1'], ['Kowalska', 'Ania', 1, '08:15', 45, '1'],
    ['Wiśniewski', 'Kuba', 1, '14:00', 60, '1'], ['Wójcik', 'Zosia', 1, '15:10', 45, '1'],
    ['Kamińska', 'Ola', 1, '16:00', 60, '1'], ['Lewandowski', 'Michał', 1, '17:15', 60, '1'],
    ['Zielińska', 'Maja', 1, '18:30', 45, '2'], ['Szymański', 'Filip', 2, '09:00', 60, '1'],
    ['Woźniak', 'Hania', 2, '14:30', 45, '1'], ['Dąbrowski', 'Antek', 2, '15:30', 60, '1'],
    ['Kozłowska', 'Lena', 2, '16:45', 60, '1'], ['Jankowski', 'Staś', 2, '18:00', 60, '1'],
    ['Mazur', 'Julka', 3, '10:20', 45, '3'], ['Krawczyk', 'Bartek', 3, '14:00', 60, '1'],
    ['Piotrowska', 'Iga', 3, '15:15', 45, '1'], ['Grabowski', 'Olek', 3, '16:15', 60, '1'],
    ['Pawłowska', 'Nina', 3, '17:30', 60, '2'], ['Michalski', 'Wojtek', 3, '18:45', 60, '1'],
    ['Król', 'Pola', 4, '08:30', 60, '1'], ['Wieczorek', 'Igor', 4, '14:15', 60, '1'],
    ['Jabłońska', 'Ala', 4, '15:30', 45, '1'], ['Wróbel', 'Janek', 4, '18:15', 45, '1'],
    ['Majewska', 'Kinga', 5, '12:00', 60, 'miesiac'], ['Olszewski', 'Adam', 5, '14:00', 45, '1'],
    ['Stępień', 'Ewa', 5, '15:00', 60, '1'], ['Malinowska', 'Gosia', 5, '16:10', 60, '1'],
    ['Jaworski', 'Leon', 6, '10:00', 60, '1'], ['Adamczyk', 'Basia', 6, '11:05', 45, '1'],
    ['Dudek', 'Szymon', 6, '12:00', 45, '2'], ['Nowicka', 'Magda', 6, '13:00', 60, '1'],
  ];
  // Zajęcia zaczęły się na początku poprzedniego miesiąca.
  const [rok, mies] = Utilities.formatDate(new Date(), STREFA, 'yyyy-MM').split('-').map(Number);
  const poczatek = Date.UTC(rok, mies - 2, 1);
  cofnietyCzas = poczatek;
  uczniowie.forEach(([nazwisko, imie, dzien, godzina, dlugosc, co], i) => {
    const data = new Date(poczatek + 864e5 + ((dzien - new Date(poczatek + 864e5).getUTCDay() + 7) % 7) * 864e5);
    const cena = (dlugosc === 60 ? 80 : 65) + (i % 3) * 10;
    obsluz({
      akcja: 'dodaj', pin: 'pokaz', nazwisko, imie, godzina, dlugosc, co, cena, data: data.toISOString().slice(0, 10),
    });
  });
  // Kilka odwołanych zajęć: nazwisko, litera, po ilu dniach szukać, ile godzin przed zajęciami.
  for (const [nazwisko, inicjal, dni, godzin] of [
    ['Kamińska', 'O', 8, 30], ['Dąbrowski', 'A', 12, 10], ['Król', 'P', 18, 3], ['Olszewski', 'A', 24, 48],
    ['Wójcik', 'Z', 32, 9], ['Mazur', 'J', 33, 24], ['Grabowski', 'O', 34, 4], ['Stępień', 'E', 36, 20], ['Jankowski', 'S', 40, 11],
  ]) {
    cofnietyCzas = poczatek + dni * 864e5;
    const z = obsluz({ akcja: 'moje', nazwisko, inicjal }).zajecia[0];
    cofnietyCzas = Date.parse(z.start) - godzin * 36e5;
    if (cofnietyCzas > Date.now()) continue;
    obsluz({ akcja: 'odwolaj', nazwisko, inicjal, id: z.id, cena: z.cena, procent: godzin < 6 ? 100 : godzin < 12 ? 50 : 0 });
  }
  cofnietyCzas = null;
  maile.length = 0;

  window.pokaz = { wydarzenia, maile, utworz };
  // Dane są zmyślone, więc w pokazie pasuje dowolny PIN z co najmniej 4 cyfr.
  return async (dane) => JSON.parse(JSON.stringify(obsluz(
    'pin' in dane ? { ...dane, pin: /^\d{4,}$/.test(dane.pin) ? 'pokaz' : 'zly' } : dane)));
};
