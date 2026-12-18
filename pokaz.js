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
  const kalendarz = {
    createEvent: utworz,
    getEvents: (a, b) => wydarzenia.filter((w) => w.getStartTime() < b && w.getEndTime() > a)
      .sort((x, y) => x.getStartTime() - y.getStartTime()),
  };

  const kod = await (await fetch('google-apps-script/Kod.gs')).text();
  const obsluz = new Function('CalendarApp', 'MailApp', 'Session', 'LockService', 'Utilities', 'ContentService',
    kod + '\nreturn obsluz_;')(
    { getDefaultCalendar: () => kalendarz },
    { sendEmail: (komu, temat, tresc) => maile.push({ komu, temat, tresc }) },
    { getEffectiveUser: () => ({ getEmail: () => 'korepetytor@example.com' }) },
    { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities, {});

  // Kilka zajętych terminów, żeby było widać, jak wyglądają.
  obsluz({ akcja: 'terminy' }).terminy.filter((_, i) => i % 7 === 3)
    .forEach((t) => utworz('Zajęte', new Date(t.start), new Date(t.koniec)));

  window.pokaz = { wydarzenia, maile, utworz };
  return async (dane) => JSON.parse(JSON.stringify(obsluz(dane)));
};
