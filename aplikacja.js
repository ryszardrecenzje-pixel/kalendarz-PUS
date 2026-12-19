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
let plan = { dni: [], zajete: [] }; // czas w minutach od północy w Polsce
let mojeZajecia = [];  // zajęcia wyszukanego ucznia, na siatce żółte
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
    li.textContent = 'Nie masz zaplanowanych zajęć. Jeśli powinny tu być, sprawdź pisownię nazwiska albo napisz do korepetytora.';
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
  plan = { dni: o.dni, zajete: o.zajete.map(naMinuty) };
  // Zacznij od bieżącego tygodnia, a gdy godziny pracy już się w nim skończyły, od następnego.
  const teraz = new Date().toISOString(), dzis = kluczDnia(teraz);
  const dzien = plan.dni.find((d) => d.zakresy.length
    && (d.data > dzis || (d.data === dzis && d.zakresy.at(-1)[1] > minutyDnia(teraz))));
  tydzien ??= poniedzialek(dzien?.data ?? dzis);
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
const zegar = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function godzinySlownie(minuty) {
  const g = Math.floor(minuty / 60), m = minuty % 60;
  return `${g} godz.${m ? ` ${m} min` : ''}`;
}
const zl = (kwota) => `${kwota.toLocaleString('pl-PL', { minimumFractionDigits: kwota % 1 ? 2 : 0, maximumFractionDigits: 2 })} zł`;

/** Ile minut pracy w tygodniu jest zajętych; nachodzące na siebie wydarzenia liczą się raz. */
function zajeteMinuty(dni) {
  let suma = 0;
  for (const d of dni) {
    let koniec = 0;
    for (const z of plan.zajete.filter((x) => x.data === d).sort((a, b) => a.od - b.od)) {
      suma += Math.max(0, z.do - Math.max(z.od, koniec));
      koniec = Math.max(koniec, z.do);
    }
  }
  return suma;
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

  const pracy = plan.dni.filter((d) => dni.includes(d.data)).flatMap((d) => d.zakresy).reduce((a, [x, y]) => a + y - x, 0);
  $('zajetosc').textContent = `Zajęte w tym tygodniu: ${godzinySlownie(zajeteMinuty(dni))} z ${godzinySlownie(pracy)} pracy`;

  const kolumny = dni.map((d) => {
    const k = el('div', 'kolumna');
    k.style.setProperty('--ile', gDo - gOd);
    for (const [a, b] of plan.dni.find((x) => x.data === d)?.zakresy ?? []) k.append(el('div', 'wolny', a, b));
    for (let h = gOd + 1; h < gDo; h++) k.append(el('div', 'linia', h * 60));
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
const oplata = (cena, p) => Math.round(cena * p) / 100;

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

function oknoOdwolania(u, z) {
  const p = procentOplaty(z.start);
  const ile = zl(oplata(z.cena, p));
  pokazOkno({
    tytul: p ? 'Uwaga, rezygnacja jest płatna' : 'Odwołać zajęcia?', termin: pelny(z), ostrzezenie: !!p,
    tresc: (z.stale ? 'Odwołujesz tylko ten jeden termin. Kolejne terminy zostają.\n' : '') + `Cena tych zajęć: ${zl(z.cena)}.\n` + (p
      ? `Do zajęć zostało mniej niż ${p === 50 ? 12 : 6} godzin. Jeśli je odwołasz, musisz zapłacić ${p === 50 ? 'połowę ceny' : 'całą cenę'}: ${ile}.`
      : 'Do zajęć zostało co najmniej 12 godzin, więc nic nie płacisz.'),
    tak: p ? `Odwołaj i zapłacę ${ile}` : 'Odwołaj zajęcia', nie: 'Zostaw zajęcia',
    akcja: async () => {
      const o = await zapytaj({ akcja: 'odwolaj', ...u, id: z.id, procent: p, cena: z.cena });
      const info = o.powiadomiono ? 'Korepetytor dostał maila o rezygnacji.'
        : 'Nie udało się wysłać maila do korepetytora, więc daj mu znać osobiście.';
      pokazOkno({
        tytul: 'Zajęcia odwołane', termin: pelny(z), ostrzezenie: !!o.procent, nie: 'Gotowe',
        tresc: (o.procent ? `Do zapłaty: ${zl(o.oplata)}. ` : 'Rezygnacja jest bez opłaty. ') + info,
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
let uczniowie = []; // { klucz, nazwa, cena }
let miesiac = null; // 'RRRR-MM' w podsumowaniu

function przycisk(tekst, opis, akcja) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'drugi'; b.textContent = tekst;
  b.setAttribute('aria-label', opis);
  b.onclick = akcja;
  return b;
}

function rysujPanel({ zajecia, stale, uczniowie: lista }) {
  uczniowie = lista.sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl'));
  rysujUczniow();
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
    li.append(przycisk('Odwołaj', `Odwołaj zajęcia: ${z.nazwa}, ${pelny(z)}`, () => pokazOkno({
      tytul: 'Odwołać te zajęcia?', termin: `${z.nazwa}: ${pelny(z)}`, ostrzezenie: true,
      tresc: `Odwołujesz Ty, więc uczeń nic nie płaci.${z.stale ? ' Kolejne terminy zostają.' : ''} Strona nie powiadamia ucznia, więc daj mu znać.`,
      tak: 'Odwołaj zajęcia', nie: 'Zostaw', poBledzie: odswiezPanel,
      akcja: async () => {
        await zapytaj({ akcja: 'usunTermin', pin, id: z.id });
        pokazOkno({ tytul: 'Zajęcia odwołane', termin: `${z.nazwa}: ${pelny(z)}`, tresc: '', nie: 'Gotowe' });
        odswiezPanel();
      },
    })));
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
    const b = przycisk('Zakończ', `Zakończ stałe zajęcia: ${opis}`, () => pokazOkno({
      tytul: 'Zakończyć stałe zajęcia?', termin: opis, ostrzezenie: true,
      tresc: 'Wszystkie przyszłe terminy znikną z kalendarza i znowu będą wolne.',
      tak: 'Zakończ zajęcia', nie: 'Zostaw', poBledzie: odswiezPanel,
      akcja: async () => {
        await zapytaj({ akcja: 'zakonczStale', pin, id: s.id });
        pokazOkno({ tytul: 'Stałe zajęcia zakończone', termin: opis, tresc: '', nie: 'Gotowe' });
        odswiezPanel();
      },
    }));
    li.append(t, b);
    return li;
  }));
}
function rysujUczniow() {
  $('panel-uczniowie').replaceChildren(...uczniowie.map((u) => {
    const li = document.createElement('li');
    const kto = document.createElement('strong');
    kto.textContent = u.nazwa;
    const f = document.createElement('form');
    f.className = 'cena'; f.noValidate = true;
    const pole = document.createElement('input');
    pole.type = 'number'; pole.min = 0; pole.step = 'any'; pole.inputMode = 'decimal'; pole.value = u.cena;
    pole.setAttribute('aria-label', `Cena zajęć: ${u.nazwa}`);
    const b = document.createElement('button');
    b.className = 'drugi'; b.textContent = 'Zapisz'; b.disabled = true;
    pole.oninput = () => { b.disabled = pole.value === '' || Number(pole.value) === u.cena; };
    f.append(pole, 'zł', b);
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (b.disabled) return;
      b.disabled = true; $('panel-blad').textContent = '';
      try {
        await zapytaj({ akcja: 'cena', pin, klucz: u.klucz, cena: Number(pole.value) });
        b.textContent = 'Zapisano';
        await odswiezPanel();
      } catch (x) { $('panel-blad').textContent = x.message; b.disabled = false; }
    };
    li.append(kto, f);
    return li;
  }));
  $('uczniowie-pusto').hidden = !!uczniowie.length;
}

// ---------- podsumowanie miesiąca ----------
const F_MIES = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', month: 'long', year: 'numeric' });
async function pokazPodsumowanie() {
  const jaki = miesiac;
  $('mies-tytul').textContent = F_MIES.format(new Date(`${jaki}-01`));
  $('mies-tresc').hidden = true; $('mies-stan').hidden = false; $('mies-stan').textContent = 'Liczę…';
  let o;
  try { o = await zapytaj({ akcja: 'podsumowanie', pin, miesiac: jaki }); } catch (e) {
    if (jaki === miesiac) $('mies-stan').textContent = e.message;
    return;
  }
  if (!pin || jaki !== miesiac) return; // w międzyczasie zmieniono miesiąc
  const suma = (pole) => o.uczniowie.reduce((a, u) => a + u[pole], 0);
  const zarobek = suma('zarobek'), oplaty = suma('oplaty');
  $('mies-godziny').textContent = godzinySlownie(suma('minuty'));
  $('mies-lekcje').textContent = `Liczba zajęć: ${suma('lekcje')}`;
  $('mies-odwolane').textContent = godzinySlownie(suma('odwolaneMinuty'));
  $('mies-odwolane-ile').textContent = `Liczba zajęć: ${suma('odwolane')}`;
  $('mies-zarobek').textContent = zl(zarobek + oplaty);
  $('mies-oplaty').textContent = `W tym opłaty za późne odwołania: ${zl(oplaty)}`;
  const planMinuty = suma('planMinuty');
  $('mies-plan').hidden = !planMinuty;
  $('mies-plan').textContent = `Do końca miesiąca zostało w planie: ${godzinySlownie(planMinuty)}, ${zl(suma('planKwota'))}.`;
  $('mies-uczniowie').replaceChildren(...o.uczniowie.sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl')).map((u) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row'; th.textContent = u.nazwa;
    tr.append(th, ...[godzinySlownie(u.minuty), godzinySlownie(u.odwolaneMinuty), zl(u.zarobek + u.oplaty)].map((t) => {
      const td = document.createElement('td');
      td.textContent = t;
      return td;
    }));
    return tr;
  }));
  $('mies-stan').hidden = !!o.uczniowie.length;
  $('mies-stan').textContent = 'W tym miesiącu nie ma żadnych zajęć.';
  $('mies-tresc').hidden = !o.uczniowie.length;
}
function zmienMiesiac(o) {
  const [r, m] = miesiac.split('-').map(Number);
  miesiac = new Date(Date.UTC(r, m - 1 + o, 1)).toISOString().slice(0, 7);
  pokazPodsumowanie();
}
$('mies-wstecz').onclick = () => zmienMiesiac(-1);
$('mies-dalej').onclick = () => zmienMiesiac(1);

const zakladki = [...document.querySelectorAll('[data-zakladka]')];
function pokazZakladke(nazwa) {
  for (const z of zakladki) {
    const ta = z.dataset.zakladka === nazwa;
    z.setAttribute('aria-pressed', ta);
    $(z.dataset.zakladka).hidden = !ta;
  }
  if (nazwa === 'zakladka-miesiac') pokazPodsumowanie();
}
for (const z of zakladki) z.onclick = () => pokazZakladke(z.dataset.zakladka);

async function odswiezPanel() {
  $('panel-blad').textContent = '';
  try {
    const o = await zapytaj({ akcja: 'panel', pin });
    if (pin) rysujPanel(o);
    if (pin && !$('zakladka-miesiac').hidden) pokazPodsumowanie();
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
    miesiac = kluczDnia(new Date()).slice(0, 7);
    pokazZakladke('zakladka-zajecia');
    pokazWidok(true);
  } catch (blad) {
    $('pin-blad').textContent = blad.message;
    $('pin').select();
  } finally { b.disabled = false; }
});
$('panel-odswiez').onclick = odswiezPanel;
$('panel-wyjdz').onclick = () => {
  pin = null;
  for (const id of ['panel-zajecia', 'panel-stale', 'panel-uczniowie', 'mies-uczniowie']) $(id).replaceChildren();
  $('mies-tresc').hidden = true;
  uczniowie = [];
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
$('stale').addEventListener('input', (e) => {
  opiszFormularz();
  // Znany uczeń: podpowiedz jego cenę.
  if (e.target.id !== 's-nazwisko' && e.target.id !== 's-imie') return;
  const wpisane = `${$('s-nazwisko').value.trim()} ${$('s-imie').value.trim()}`.toLocaleLowerCase('pl');
  const u = uczniowie.find((x) => x.nazwa.toLocaleLowerCase('pl') === wpisane);
  if (u) $('s-cena').value = u.cena;
});

async function dodajStale(dane) {
  const o = await zapytaj({ akcja: 'dodaj', pin, ...dane });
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
  $('s-nazwisko').value = $('s-imie').value = $('s-cena').value = '';
  pokazOkno({
    tytul: 'Zajęcia dodane', termin: `${o.nazwa}: ${kiedy}`,
    tresc: `${dane.co === 'raz' ? 'Termin' : 'Pierwszy raz'}: ${F_DZIEN.format(new Date(o.start))}. Cena: ${zl(dane.cena)}.`, nie: 'Gotowe',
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
      cena: $('s-cena').value === '' ? null : Number($('s-cena').value),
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
