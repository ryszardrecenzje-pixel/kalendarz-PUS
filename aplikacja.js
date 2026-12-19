'use strict';
const $ = (id) => document.getElementById(id);
const STREFA = 'Europe/Warsaw';
const GODZINA = 3600 * 1000;
const fmt = (opcje) => new Intl.DateTimeFormat('pl-PL', { timeZone: STREFA, ...opcje });
const F_GODZ = fmt({ hour: '2-digit', minute: '2-digit' });
const F_DZIEN = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const F_TYDZ = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const F_SKROT = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', weekday: 'short' });
const F_KLUCZ = new Intl.DateTimeFormat('sv-SE', { timeZone: STREFA }); // RRRR-MM-DD
const kluczDnia = (iso) => F_KLUCZ.format(new Date(iso));
const zakres = (t) => `${F_GODZ.format(new Date(t.start))}–${F_GODZ.format(new Date(t.koniec))}`;
const pelny = (t) => `${F_DZIEN.format(new Date(t.start))}, ${zakres(t)}`;

let polacz;            // funkcja wysyłająca polecenie do zaplecza
let plan = { dni: [], zajete: [], najwczesniej: null }; // czas w minutach od północy w Polsce
let mojeZajecia = [];  // zajęcia wyszukanego ucznia, na siatce żółte
let ustawienia = { stawka: {}, dlugosci: [60, 45] };
let tydzien = null;    // poniedziałek pokazywanego tygodnia, 'RRRR-MM-DD'

// ---------- połączenie ----------
async function przezSiec(dane) {
  let odpowiedz;
  try {
    // text/plain, bo Apps Script nie obsługuje zapytań wstępnych CORS
    const r = await fetch(window.ADRES_ZAPLECZA, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(dane),
    });
    odpowiedz = await r.json();
  } catch {
    throw new Error('Brak odpowiedzi z kalendarza. Sprawdź internet, potem odśwież stronę, żeby zobaczyć, co zostało zapisane.');
  }
  return odpowiedz;
}
async function zapytaj(dane) {
  const o = await polacz(dane);
  if (!o.ok) throw new Error(o.blad);
  return o;
}

// ---------- uczeń ----------
function uczen() {
  const nazwisko = $('nazwisko').value.trim();
  const inicjal = $('inicjal').value.trim();
  const blad = !/^\p{L}[\p{L} '’-]+$/u.test(nazwisko) ? ['nazwisko', 'Wpisz swoje nazwisko (same litery).']
    : !/^\p{L}$/u.test(inicjal) ? ['inicjal', 'Wpisz pierwszą literę imienia.'] : null;
  $('uczen-blad').textContent = blad ? blad[1] : '';
  if (blad) { $(blad[0]).focus(); return null; }
  try { localStorage.setItem('uczen', JSON.stringify({ nazwisko, inicjal })); } catch { /* tryb prywatny */ }
  return { nazwisko, inicjal };
}

async function pokazMoje(u, pokazTydzien) {
  const { zajecia } = await zapytaj({ akcja: 'moje', ...u });
  // W międzyczasie ktoś mógł wpisać inne nazwisko.
  if (u.nazwisko !== $('nazwisko').value.trim() || u.inicjal !== $('inicjal').value.trim()) return;
  mojeZajecia = zajecia;
  if (pokazTydzien && zajecia.length) tydzien = poniedzialek(kluczDnia(zajecia[0].start));
  if (tydzien) rysuj();
  const lista = $('moje-lista');
  lista.replaceChildren(...zajecia.map((z) => {
    const li = document.createElement('li');
    const opis = document.createElement('span');
    opis.textContent = pelny(z);
    if (z.stale) opis.append(' ', znacznik(z.stale));
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'drugi'; b.textContent = 'Odwołaj';
    b.setAttribute('aria-label', `Odwołaj zajęcia: ${pelny(z)}`);
    b.onclick = () => oknoOdwolania(u, z);
    li.append(opis, b);
    return li;
  }));
  if (!zajecia.length) {
    const li = document.createElement('li');
    li.textContent = 'Nie masz zaplanowanych zajęć. Wybierz dzień i godzinę w kalendarzu.';
    lista.append(li);
  }
  $('moje').hidden = false;
}

function znacznik(tekst) {
  const s = document.createElement('span');
  s.className = 'znacznik'; s.textContent = tekst;
  return s;
}

// ---------- kalendarz ----------
async function wczytaj() {
  const o = await zapytaj({ akcja: 'terminy' });
  ustawienia = o.ustawienia;
  plan = {
    dni: o.dni,
    zajete: o.zajete.map(naMinuty),
    najwczesniej: { data: kluczDnia(o.najwczesniej), od: minutyDnia(o.najwczesniej) },
  };
  // Zacznij od tygodnia z najbliższym wolnym terminem.
  const wolny = plan.dni.find((d) => d.zakresy.some(([a, b]) => {
    for (let h = Math.floor(a / 60); h * 60 < b; h++) if (pierwszyWolny(d.data, h)) return true;
    return false;
  }));
  tydzien ??= poniedzialek(wolny?.data ?? kluczDnia(new Date()));
  rysuj();
  $('stan').hidden = true;
  $('plan').hidden = false;
}
async function odswiez(u) {
  try { await Promise.all([wczytaj(), u && pokazMoje(u)]); } catch (e) { pokazStan(e.message); }
}
function pokazStan(tekst) { $('stan').textContent = tekst; $('stan').hidden = false; }

function dodajDni(klucz, ile) {
  return new Date(Date.parse(klucz) + ile * 24 * GODZINA).toISOString().slice(0, 10);
}
function poniedzialek(klucz) {
  return dodajDni(klucz, -((new Date(klucz).getUTCDay() + 6) % 7));
}
const minutyDnia = (iso) => { const [g, m] = F_GODZ.format(new Date(iso)).split(':'); return g * 60 + Number(m); };
const naMinuty = (z) => ({ data: kluczDnia(z.start), od: minutyDnia(z.start), do: minutyDnia(z.koniec) || 1440 });
const ileMinut = (z) => (new Date(z.koniec) - new Date(z.start)) / 60000;
const zegar = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Data i minuty w Polsce -> moment w czasie. */
function chwila(data, m) {
  const naiwnie = Date.parse(`${data}T${zegar(m)}:00Z`);
  const wPolsce = Date.parse(`${kluczDnia(naiwnie)}T${F_GODZ.format(naiwnie)}:00Z`);
  return new Date(naiwnie - (wPolsce - naiwnie));
}

/** Dlaczego nie można zarezerwować; pusty tekst = można. */
function przeszkoda(data, od, minuty) {
  const doKiedy = od + minuty;
  const n = plan.najwczesniej;
  const zakresy = plan.dni.find((d) => d.data === data)?.zakresy ?? [];
  if (!zakresy.some(([a, b]) => od >= a && doKiedy <= b)) return 'Te zajęcia wychodzą poza godziny pracy. Wybierz wcześniejszą godzinę albo krótsze zajęcia.';
  if (data < n.data || (data === n.data && od < n.od)) return 'Na tę godzinę jest już za późno. Wybierz późniejszą.';
  const z = plan.zajete.find((x) => x.data === data && x.od < doKiedy && x.do > od);
  return z ? `Ten czas nachodzi na zajęty termin ${zegar(z.od)}–${zegar(z.do)}.` : '';
}
/** Pierwszy możliwy początek zajęć w danej godzinie zegarowej. */
function pierwszyWolny(data, h) {
  for (const minuty of [...ustawienia.dlugosci].sort((a, b) => b - a)) {
    for (let m = h * 60; m < h * 60 + 60; m += 5) if (!przeszkoda(data, m, minuty)) return { od: m, minuty };
  }
  return null;
}

function rysuj() {
  $('tydzien-tytul').textContent = F_TYDZ.formatRange(new Date(tydzien), new Date(dodajDni(tydzien, 6)));
  $('wstecz').disabled = tydzien <= poniedzialek(kluczDnia(new Date()));
  $('dalej').disabled = !plan.dni.length || tydzien >= poniedzialek(plan.dni.at(-1).data);

  const granice = plan.dni.flatMap((d) => d.zakresy.flat());
  const gOd = Math.floor(Math.min(...granice, 1440) / 60);
  const gDo = Math.ceil(Math.max(...granice, gOd * 60) / 60);
  const el = (tag, klasa, od, doKiedy) => {
    const e = document.createElement(tag);
    e.className = klasa;
    if (tag === 'button') e.type = 'button';
    if (od !== undefined) e.style.setProperty('--od', od / 60 - gOd);
    if (doKiedy !== undefined) e.style.setProperty('--ile', (doKiedy - od) / 60);
    return e;
  };
  const blok = (tag, klasa, z) => {
    const b = el(tag, klasa, Math.max(z.od, gOd * 60), Math.min(z.do, gDo * 60));
    const a = document.createElement('span'), c = document.createElement('span');
    a.textContent = `${zegar(z.od)}–`; c.textContent = zegar(z.do);
    b.append(a, c);
    return b;
  };

  const dni = Array.from({ length: 7 }, (_, i) => dodajDni(tydzien, i));
  const dzis = kluczDnia(new Date());
  const glowki = dni.map((d) => {
    const g = el('div', d === dzis ? 'glowka dzis' : 'glowka');
    const nr = document.createElement('b');
    nr.textContent = Number(d.slice(8));
    g.append(F_SKROT.format(new Date(d)), nr);
    return g;
  });
  const os = el('div', 'os');
  os.style.setProperty('--ile', gDo - gOd);
  for (let h = gOd; h < gDo; h++) {
    const s = el('span', '', h * 60);
    s.textContent = zegar(h * 60);
    os.append(s);
  }

  const n = plan.najwczesniej;
  const kolumny = dni.map((d) => {
    const k = el('div', 'kolumna');
    k.style.setProperty('--ile', gDo - gOd);
    for (const [a, b] of plan.dni.find((x) => x.data === d)?.zakresy ?? []) {
      const od = d < n.data ? b : d === n.data ? Math.max(a, n.od) : a;
      if (od < b) k.append(el('div', 'wolny', od, b));
    }
    for (let h = gOd; h < gDo; h++) {
      if (h > gOd) k.append(el('div', 'linia', h * 60));
      const w = pierwszyWolny(d, h);
      if (!w) continue;
      const b = el('button', 'godzina', h * 60, h * 60 + 60);
      b.setAttribute('aria-label', `Zarezerwuj: ${F_DZIEN.format(chwila(d, 720))}, od ${zegar(w.od)}`);
      b.onclick = () => { const u = uczen(); if (u) oknoRezerwacji(u, d, w); };
      k.append(b);
    }
    const moje = mojeZajecia.map((z) => ({ z, ...naMinuty(z) })).filter((x) => x.data === d);
    for (const z of plan.zajete) {
      if (z.data !== d || moje.some((x) => x.od <= z.od && x.do >= z.do)) continue;
      const b = blok('div', 'blok', z);
      b.setAttribute('aria-label', `Zajęte ${zegar(z.od)}–${zegar(z.do)}`);
      k.append(b);
    }
    for (const x of moje) {
      if (x.do <= gOd * 60 || x.od >= gDo * 60) continue;
      const b = blok('button', 'blok moj', x);
      b.setAttribute('aria-label', `Twoje zajęcia: ${pelny(x.z)}. Odwołaj`);
      b.onclick = () => { const u = uczen(); if (u) oknoOdwolania(u, x.z); };
      k.append(b);
    }
    return k;
  });
  $('siatka').replaceChildren(el('div', 'glowka'), ...glowki, os, ...kolumny);
}
function zmienTydzien(o) {
  tydzien = dodajDni(tydzien, 7 * o);
  rysuj();
}

// ---------- opłaty ----------
function procentOplaty(start) {
  const zostalo = new Date(start) - Date.now();
  return zostalo < 6 * GODZINA ? 100 : zostalo < 12 * GODZINA ? 50 : 0;
}
function opisOplaty(p, minuty) {
  const stawka = ustawienia.stawka[minuty];
  const kwota = stawka ? ` (${(stawka * p / 100).toLocaleString('pl-PL')} zł)` : '';
  return (p === 50 ? 'połowa stawki' : 'cała stawka') + kwota;
}
const doZaplaty = (p, minuty) => opisOplaty(p, minuty).replace('połowa stawki', 'połowę stawki').replace('cała stawka', 'całą stawkę');

// ---------- okno ----------
const okno = $('okno');
let zajete = false;
function pokazOkno({ tytul, termin, tresc, tak, nie, ostrzezenie, akcja, poBledzie = () => odswiez(uczen()) }) {
  $('okno-tytul').textContent = tytul;
  $('okno-termin').textContent = termin;
  $('okno-tresc').textContent = tresc;
  $('okno-blad').textContent = '';
  okno.classList.toggle('ostrzezenie', !!ostrzezenie);
  const t = $('okno-tak'), n = $('okno-nie');
  t.hidden = !akcja; t.textContent = tak || ''; t.className = ostrzezenie ? 'grozny' : '';
  n.textContent = nie;
  n.onclick = () => okno.close();
  t.onclick = async () => {
    zajete = t.disabled = n.disabled = true; t.textContent = 'Zapisuję…'; $('okno-blad').textContent = '';
    try { await akcja(); } catch (e) {
      $('okno-blad').textContent = e.message;
      t.hidden = true; n.textContent = 'Zamknij';
      poBledzie();
    } finally { zajete = t.disabled = n.disabled = false; }
  };
  if (!okno.open) okno.showModal();
  (akcja ? t : n).focus();
}
okno.addEventListener('cancel', (e) => { if (zajete) e.preventDefault(); });

const oknoZapis = $('okno-zapis');
let zapis = null; // { u, data } rezerwacji, która jest właśnie ustawiana
let zapisuje = false;
const wybranyOd = () => Number($('z-godzina').value) * 60 + Number($('z-minuty').value);
function opcje(select, wartosci, opis, wybrana) {
  select.replaceChildren(...wartosci.map((w) => new Option(opis(w), w, false, w === wybrana)));
}
function oknoRezerwacji(u, data, w) {
  zapis = { u, data };
  $('zapis-dzien').textContent = F_DZIEN.format(chwila(data, 720));
  const godziny = new Set();
  for (const [a, b] of plan.dni.find((d) => d.data === data).zakresy) {
    for (let h = Math.floor(a / 60); h * 60 < b; h++) godziny.add(h);
  }
  const dwie = (x) => String(x).padStart(2, '0');
  opcje($('z-godzina'), [...godziny], dwie, Math.floor(w.od / 60));
  opcje($('z-minuty'), Array.from({ length: 12 }, (_, i) => i * 5), dwie, w.od % 60);
  opcje($('z-dlugosc'), ustawienia.dlugosci, (m) => `${m} min`, w.minuty);
  opiszZapis();
  oknoZapis.showModal();
}
function opiszZapis() {
  const od = wybranyOd(), minuty = Number($('z-dlugosc').value);
  const problem = przeszkoda(zapis.data, od, minuty);
  const p = procentOplaty(chwila(zapis.data, od));
  $('zapis-blad').textContent = problem;
  $('zapis-tak').disabled = !!problem;
  $('zapis-opis').textContent = problem ? '' : `Zajęcia ${zegar(od)}–${zegar(od + minuty)}. ` + (p
    ? `Zostało do nich mniej niż ${p === 50 ? 12 : 6} godzin. Jeśli je zarezerwujesz i zrezygnujesz, zapłacisz ${doZaplaty(p, minuty)}.`
    : 'Za darmo odwołasz je najpóźniej 12 godzin przed rozpoczęciem.');
}
$('zapis').addEventListener('change', opiszZapis);
$('zapis-nie').onclick = () => oknoZapis.close();
oknoZapis.addEventListener('cancel', (e) => { if (zapisuje) e.preventDefault(); });
$('zapis').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { u, data } = zapis;
  const od = wybranyOd(), dlugosc = Number($('z-dlugosc').value);
  const pola = $('zapis').querySelectorAll('button, select');
  zapisuje = true;
  pola.forEach((x) => { x.disabled = true; });
  $('zapis-tak').textContent = 'Zapisuję…'; $('zapis-blad').textContent = '';
  let blad = '';
  try {
    await zapytaj({ akcja: 'rezerwuj', ...u, data, godzina: zegar(od), dlugosc });
    oknoZapis.close();
    pokazOkno({
      tytul: 'Zajęcia zarezerwowane', termin: pelny({ start: chwila(data, od), koniec: chwila(data, od + dlugosc) }),
      tresc: 'Termin jest zapisany w kalendarzu korepetytora. Do zobaczenia!', nie: 'Gotowe',
    });
  } catch (x) { blad = x.message; }
  zapisuje = false;
  pola.forEach((x) => { x.disabled = false; });
  $('zapis-tak').textContent = 'Zarezerwuj';
  await odswiez(u);
  if (blad && oknoZapis.open) { opiszZapis(); $('zapis-blad').textContent = blad; }
});

function oknoOdwolania(u, z) {
  const p = procentOplaty(z.start);
  pokazOkno({
    tytul: p ? 'Uwaga, rezygnacja jest płatna' : 'Odwołać zajęcia?', termin: pelny(z), ostrzezenie: !!p,
    tresc: (z.stale ? 'Odwołujesz tylko ten jeden termin. Kolejne terminy zostają. ' : '') + (p ? `Do zajęć zostało mniej niż ${p === 50 ? 12 : 6} godzin. Jeśli je odwołasz, musisz zapłacić ${doZaplaty(p, ileMinut(z))} za zajęcia.`
      : 'Do zajęć zostało co najmniej 12 godzin, więc nic nie płacisz.'),
    tak: p ? 'Odwołaj i zapłacę' : 'Odwołaj zajęcia', nie: 'Zostaw zajęcia',
    akcja: async () => {
      const o = await zapytaj({ akcja: 'odwolaj', ...u, id: z.id, procent: p });
      const info = o.powiadomiono ? 'Korepetytor dostał maila o rezygnacji.'
        : 'Nie udało się wysłać maila do korepetytora, więc daj mu znać osobiście.';
      pokazOkno({
        tytul: 'Zajęcia odwołane', termin: pelny(z), ostrzezenie: !!o.procent, nie: 'Gotowe',
        tresc: (o.procent ? `Do zapłaty: ${opisOplaty(o.procent, ileMinut(z))}. ` : 'Rezygnacja jest bez opłaty. ') + info,
      });
      odswiez(u);
    },
  });
}

// ---------- panel korepetytora ----------
const F_DZIEN_TYG = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', weekday: 'long' });
/** np. „czwartek, 17:00, co 2 tygodnie” albo „co miesiąc, 2. czwartek, 17:00” */
function opisSerii(data, godzina, co) {
  const dzien = F_DZIEN_TYG.format(new Date(data));
  return co === 'co miesiąc' ? `${co}, ${Math.ceil(Number(data.slice(8)) / 7)}. ${dzien} miesiąca, ${godzina}`
    : `${dzien}, ${godzina}, ${co}`;
}
let pin = null; // tylko w pamięci, znika po wyjściu lub odświeżeniu strony

function rysujPanel({ zajecia, stale }) {
  const dni = [];
  let poprzedni = null;
  for (const z of zajecia) {
    const klucz = kluczDnia(z.start);
    if (klucz !== poprzedni) {
      const h = document.createElement('h3');
      h.textContent = F_DZIEN.format(new Date(z.start));
      const ul = document.createElement('ul');
      ul.className = 'lista';
      dni.push(h, ul);
      poprzedni = klucz;
    }
    const li = document.createElement('li');
    const g = document.createElement('span');
    g.className = 'godz'; g.textContent = zakres(z);
    const kto = document.createElement('strong');
    kto.textContent = z.nazwa;
    li.append(g, kto);
    if (z.stale) li.append(znacznik(z.stale));
    dni.at(-1).append(li);
  }
  if (!dni.length) {
    const p = document.createElement('p');
    p.textContent = 'Nikt nie jest jeszcze zapisany.';
    dni.push(p);
  }
  $('panel-zajecia').replaceChildren(...dni);

  const nr = (s) => (new Date(s.od).getUTCDay() + 6) % 7;
  stale.sort((a, b) => nr(a) - nr(b) || a.godzina.localeCompare(b.godzina));
  $('panel-stale').replaceChildren(...stale.map((s) => {
    const opis = `${s.nazwa}: ${opisSerii(s.od, s.godzina, s.co)}, ${s.minuty} min`;
    const li = document.createElement('li');
    const t = document.createElement('span');
    t.textContent = opis;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'drugi'; b.textContent = 'Zakończ';
    b.setAttribute('aria-label', `Zakończ stałe zajęcia: ${opis}`);
    b.onclick = () => pokazOkno({
      tytul: 'Zakończyć stałe zajęcia?', termin: opis, ostrzezenie: true,
      tresc: 'Wszystkie przyszłe terminy znikną z kalendarza i znowu będą wolne.',
      tak: 'Zakończ zajęcia', nie: 'Zostaw', poBledzie: odswiezPanel,
      akcja: async () => {
        await zapytaj({ akcja: 'zakonczStale', pin, id: s.id });
        pokazOkno({ tytul: 'Stałe zajęcia zakończone', termin: opis, tresc: '', nie: 'Gotowe' });
        odswiezPanel();
      },
    });
    li.append(t, b);
    return li;
  }));
}
async function odswiezPanel() {
  $('panel-blad').textContent = '';
  try {
    const o = await zapytaj({ akcja: 'panel', pin });
    if (pin) rysujPanel(o);
  } catch (e) { $('panel-blad').textContent = e.message; }
}
function pokazWidok(panel) {
  $('panel').hidden = !panel;
  $('widok-ucznia').hidden = panel;
  $('podtytul').hidden = panel;
  scrollTo(0, 0);
}

$('wejscie').onclick = () => {
  if (pin || !polacz) return;
  $('pin').value = ''; $('pin-blad').textContent = '';
  $('pin-pokaz').hidden = !!window.ADRES_ZAPLECZA;
  $('okno-pin').showModal();
};
$('pin-wroc').onclick = () => $('okno-pin').close();
$('pin-formularz').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = e.target.querySelector('button');
  const wpisany = $('pin').value.trim();
  b.disabled = true; $('pin-blad').textContent = '';
  try {
    const o = await zapytaj({ akcja: 'panel', pin: wpisany });
    if (!$('okno-pin').open) return; // zamknięte w trakcie sprawdzania
    pin = wpisany;
    $('okno-pin').close();
    rysujPanel(o);
    $('s-data').min = kluczDnia(new Date());
    $('s-data').value ||= dodajDni(kluczDnia(new Date()), 1);
    opiszFormularz();
    pokazWidok(true);
  } catch (blad) {
    $('pin-blad').textContent = blad.message;
    $('pin').select();
  } finally { b.disabled = false; }
});
$('panel-odswiez').onclick = odswiezPanel;
$('panel-wyjdz').onclick = () => {
  pin = null;
  $('panel-zajecia').replaceChildren(); $('panel-stale').replaceChildren();
  $('moje').hidden = true;
  mojeZajecia = [];
  pokazWidok(false);
  odswiez();
};

const nazwaCo = (v) => $('s-co').querySelector(`[value="${v}"]`).textContent;
function opiszFormularz() {
  const d = $('s-data').value, g = $('s-godzina').value;
  $('s-opis').textContent = d && g ? `Zajęcia będą: ${opisSerii(d, g, nazwaCo($('s-co').value))}, ${$('s-dlugosc').value} min.` : '';
}
$('stale').addEventListener('input', opiszFormularz);

async function dodajStale(dane) {
  const o = await zapytaj({ akcja: 'dodajStale', pin, ...dane });
  const kiedy = `${opisSerii(dane.data, dane.godzina, nazwaCo(dane.co))}, ${dane.dlugosc} min`;
  if (o.kolizje) {
    pokazOkno({
      tytul: 'Część terminów jest zajęta', termin: kiedy, ostrzezenie: true,
      tresc: 'W tych dniach masz już coś w kalendarzu:\n' + o.kolizje.map((k) => `${F_DZIEN.format(new Date(k.start))}: ${k.co}`).join('\n'),
      tak: 'Dodaj bez tych dni', nie: 'Wróć', poBledzie: odswiezPanel,
      akcja: () => dodajStale({ ...dane, pomin: true }),
    });
    return;
  }
  $('s-nazwisko').value = $('s-imie').value = '';
  pokazOkno({
    tytul: 'Stałe zajęcia dodane', termin: `${o.nazwa}: ${kiedy}`,
    tresc: `Pierwszy raz: ${F_DZIEN.format(new Date(o.start))}.`, nie: 'Gotowe',
  });
  odswiezPanel();
}
$('stale').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = e.target.querySelector('button');
  b.disabled = true; $('stale-blad').textContent = '';
  try {
    await dodajStale({
      nazwisko: $('s-nazwisko').value, imie: $('s-imie').value,
      data: $('s-data').value, godzina: $('s-godzina').value, co: $('s-co').value, dlugosc: Number($('s-dlugosc').value),
    });
  } catch (blad) { $('stale-blad').textContent = blad.message; } finally { b.disabled = false; }
});

// ---------- start ----------
$('uczen').addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = uczen();
  if (!u || !polacz) return;
  const b = e.submitter || $('uczen').querySelector('button');
  b.disabled = true;
  try { await pokazMoje(u, true); } catch (blad) { $('uczen-blad').textContent = blad.message; }
  b.disabled = false;
});
// Po zmianie nazwiska lista poprzedniej osoby znika.
$('uczen').addEventListener('input', () => {
  $('moje').hidden = true; $('uczen-blad').textContent = '';
  if (mojeZajecia.length) { mojeZajecia = []; rysuj(); }
});
$('wstecz').onclick = () => zmienTydzien(-1);
$('dalej').onclick = () => zmienTydzien(1);

(async () => {
  try {
    const u = JSON.parse(localStorage.getItem('uczen'));
    if (u) { $('nazwisko').value = u.nazwisko; $('inicjal').value = u.inicjal; }
  } catch { /* brak zapisanych danych */ }
  try {
    $('baner').hidden = !!window.ADRES_ZAPLECZA;
    polacz = window.ADRES_ZAPLECZA ? przezSiec : await window.uruchomPokaz();
    await wczytaj();
  } catch (e) { pokazStan(e.message); }
})();
