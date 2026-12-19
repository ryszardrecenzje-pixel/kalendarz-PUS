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
      setDescription: (t) => { w.opis = t; },
      getStartTime: () => od, getEndTime: () => doKiedy, isAllDayEvent: () => !!opcje.calodniowe,
      getTag: (k) => tagi[k] ?? null, setTag: (k, v) => { tagi[k] = v; },
      deleteEvent: () => { wydarzenia.splice(wydarzenia.indexOf(w), 1); },
    };
    wydarzenia.push(w);
    return w;
  };
  // Seria cotygodniowa: 30 tygodni osobnych terminów z tym samym id, jak w Google.
  const rozwin = (seria, p, od, doKiedy) => {
    for (let i = wydarzenia.length - 1; i >= 0; i--) if (wydarzenia[i].id === seria.id) wydarzenia.splice(i, 1);
    const godzina = Utilities.formatDate(od, STREFA, 'HH:mm');
    const dzien = Date.parse(Utilities.formatDate(od, STREFA, 'yyyy-MM-dd'));
    for (let t = 0; t < 30; t++) {
      const start = Utilities.parseDate(new Date(dzien + t * 7 * 864e5).toISOString().slice(0, 10) + ' ' + godzina);
      if ((p.koniec && start > p.koniec) || p.bez.includes(+start)) continue;
      utworz(seria.tytul, start, new Date(+start + (doKiedy - od))).id = seria.id;
    }
  };
  const serie = {};
  const newRecurrence = () => {
    const p = {
      bez: [], koniec: null, addWeeklyRule: () => ({ until: (d) => { p.koniec = d; } }),
      setTimeZone() {}, addDateExclusion: (d) => p.bez.push(+d),
    };
    return p;
  };
  const kalendarz = {
    createEventSeries(tytul, od, doKiedy, p) {
      const s = {
        id: 'seria-' + (++numer), tytul, getId: () => s.id,
        setRecurrence: (p2, a, b) => rozwin(s, p2, a, b),
        deleteEventSeries: () => rozwin(s, { bez: [], koniec: new Date(0) }, od, doKiedy),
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
  const kod = (await (await fetch('google-apps-script/Kod.gs?v=4')).text()).replace("PIN: ''", "PIN: 'pokaz'");
  const obsluz = new Function('CalendarApp', 'MailApp', 'Session', 'LockService', 'Utilities', 'PropertiesService', 'CacheService',
    kod + '\nreturn obsluz_;')(
    { getDefaultCalendar: () => kalendarz, newRecurrence },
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

  // Kilka zajętych terminów, żeby było widać, jak wyglądają.
  obsluz({ akcja: 'terminy' }).terminy.filter((_, i) => (i * 7) % 11 < 3)
    .forEach((t) => utworz('Zajęte', new Date(t.start), new Date(t.koniec)));

  window.pokaz = { wydarzenia, maile, utworz };
  // Dane są zmyślone, więc w pokazie pasuje dowolny PIN z co najmniej 4 cyfr.
  return async (dane) => JSON.parse(JSON.stringify(obsluz(
    'pin' in dane ? { ...dane, pin: /^\d{4,}$/.test(dane.pin) ? 'pokaz' : 'zly' } : dane)));
};
