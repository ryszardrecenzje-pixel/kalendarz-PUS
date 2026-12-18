'use strict';
const $ = (id) => document.getElementById(id);
const STREFA = 'Europe/Warsaw';
const GODZINA = 3600 * 1000;
const fmt = (opcje) => new Intl.DateTimeFormat('pl-PL', { timeZone: STREFA, ...opcje });
const F_GODZ = fmt({ hour: '2-digit', minute: '2-digit' });
const F_DZIEN = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const F_MIES = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const F_KLUCZ = new Intl.DateTimeFormat('sv-SE', { timeZone: STREFA }); // RRRR-MM-DD
const kluczDnia = (iso) => F_KLUCZ.format(new Date(iso));
const zakres = (t) => `${F_GODZ.format(new Date(t.start))}–${F_GODZ.format(new Date(t.koniec))}`;
const pelny = (t) => `${F_DZIEN.format(new Date(t.start))}, ${zakres(t)}`;

let polacz;            // funkcja wysyłająca polecenie do zaplecza
let terminy = [];
let ustawienia = { stawka: 0 };
let wybranyDzien = null;
let miesiac = null;    // 'RRRR-MM'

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
    throw new Error('Brak odpowiedzi z kalendarza. Sprawdź internet, potem kliknij „Pokaż moje zajęcia”, żeby zobaczyć, co zostało zapisane.');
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

async function pokazMoje(u) {
  const { zajecia } = await zapytaj({ akcja: 'moje', ...u });
  // W międzyczasie ktoś mógł wpisać inne nazwisko.
  if (u.nazwisko !== $('nazwisko').value.trim() || u.inicjal !== $('inicjal').value.trim()) return;
  const lista = $('moje-lista');
  lista.replaceChildren(...zajecia.map((z) => {
    const li = document.createElement('li');
    const opis = document.createElement('span');
    opis.textContent = pelny(z);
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

// ---------- kalendarz ----------
async function wczytaj() {
  const o = await zapytaj({ akcja: 'terminy' });
  terminy = o.terminy;
  ustawienia = o.ustawienia;
  $('zasada-50').textContent = opisOplaty(50);
  $('zasada-100').textContent = opisOplaty(100);
  if (!wybranyDzien) {
    const pierwszy = terminy.find((t) => t.wolny);
    wybranyDzien = pierwszy ? kluczDnia(pierwszy.start) : null;
  }
  miesiac ??= (wybranyDzien || kluczDnia(new Date())).slice(0, 7);
  rysuj();
  $('stan').hidden = true;
  $('plan').hidden = false;
}
async function odswiez(u) {
  try { await Promise.all([wczytaj(), u && pokazMoje(u)]); } catch (e) { pokazStan(e.message); }
}
function pokazStan(tekst) { $('stan').textContent = tekst; $('stan').hidden = false; }

function wolneSlowo(n) {
  if (n === 1) return '1 wolny';
  return n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? `${n} wolne` : `${n} wolnych`;
}
function rysuj() {
  const [rok, mc] = miesiac.split('-').map(Number);
  $('miesiac').textContent = F_MIES.format(new Date(Date.UTC(rok, mc - 1, 1)));
  const ostatni = terminy.length ? kluczDnia(terminy.at(-1).start).slice(0, 7) : miesiac;
  $('wstecz').disabled = miesiac <= kluczDnia(new Date()).slice(0, 7);
  $('dalej').disabled = miesiac >= ostatni;

  const naDzien = Object.groupBy ? Object.groupBy(terminy, (t) => kluczDnia(t.start))
    : terminy.reduce((a, t) => ((a[kluczDnia(t.start)] ??= []).push(t), a), {});
  const kratki = [];
  const przesuniecie = (new Date(Date.UTC(rok, mc - 1, 1)).getUTCDay() + 6) % 7;
  for (let i = 0; i < przesuniecie; i++) kratki.push(document.createElement('span'));
  const ile = new Date(Date.UTC(rok, mc, 0)).getUTCDate();
  for (let d = 1; d <= ile; d++) {
    const klucz = `${miesiac}-${String(d).padStart(2, '0')}`;
    const tego = naDzien[klucz] || [];
    const wolne = tego.filter((t) => t.wolny).length;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dzien'; b.textContent = d;
    b.disabled = !wolne;
    b.setAttribute('aria-pressed', klucz === wybranyDzien);
    if (tego.length) {
      const s = document.createElement('small');
      s.textContent = wolne ? wolneSlowo(wolne) : 'brak';
      b.append(' ', s);
    }
    b.onclick = () => {
      wybranyDzien = klucz; rysuj();
      document.querySelector('.dzien[aria-pressed=true]').focus({ preventScroll: true });
      if (innerWidth < 832) document.querySelector('.godziny').scrollIntoView({ block: 'nearest' });
    };
    kratki.push(b);
  }
  while (kratki.length % 7) kratki.push(document.createElement('span'));
  $('dni').replaceChildren(...kratki);

  const dnia = naDzien[wybranyDzien] || [];
  $('dzien-tytul').textContent = wybranyDzien ? F_DZIEN.format(new Date(wybranyDzien + 'T12:00:00Z')) : 'Brak wolnych terminów';
  $('godziny-lista').replaceChildren(...dnia.map((t) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'godzina';
    b.textContent = t.wolny ? zakres(t) : `${F_GODZ.format(new Date(t.start))} zajęte`;
    b.disabled = !t.wolny;
    b.onclick = () => { const u = uczen(); if (u) oknoRezerwacji(u, t); };
    return b;
  }));
  if (!dnia.length) {
    const p = document.createElement('p');
    p.textContent = 'W najbliższym czasie wszystko jest zajęte. Zajrzyj tu później.';
    $('godziny-lista').append(p);
  }
}
function zmienMiesiac(o) {
  const [r, m] = miesiac.split('-').map(Number);
  miesiac = new Date(Date.UTC(r, m - 1 + o, 1)).toISOString().slice(0, 7);
  rysuj();
}

// ---------- opłaty ----------
function procentOplaty(start) {
  const zostalo = new Date(start) - Date.now();
  return zostalo < 6 * GODZINA ? 100 : zostalo < 12 * GODZINA ? 50 : 0;
}
function opisOplaty(p) {
  const kwota = ustawienia.stawka ? ` (${(ustawienia.stawka * p / 100).toLocaleString('pl-PL')} zł)` : '';
  return (p === 50 ? 'połowa stawki' : 'cała stawka') + kwota;
}
const doZaplaty = (p) => opisOplaty(p).replace('połowa stawki', 'połowę stawki').replace('cała stawka', 'całą stawkę');

// ---------- okno ----------
const okno = $('okno');
let zajete = false;
function pokazOkno({ tytul, termin, tresc, tak, nie, ostrzezenie, akcja }) {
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
      odswiez(uczen());
    } finally { zajete = t.disabled = n.disabled = false; }
  };
  if (!okno.open) okno.showModal();
  (akcja ? t : n).focus();
}
okno.addEventListener('cancel', (e) => { if (zajete) e.preventDefault(); });

function oknoRezerwacji(u, t) {
  const p = procentOplaty(t.start);
  pokazOkno({
    tytul: 'Zarezerwować zajęcia?', termin: pelny(t),
    tresc: p ? `Do zajęć zostało mniej niż ${p === 50 ? 12 : 6} godzin. Jeśli je zarezerwujesz i zrezygnujesz, zapłacisz ${doZaplaty(p)}.`
      : 'Za darmo odwołasz je najpóźniej 12 godzin przed rozpoczęciem.',
    tak: 'Zarezerwuj', nie: 'Wróć',
    akcja: async () => {
      await zapytaj({ akcja: 'rezerwuj', ...u, start: t.start });
      pokazOkno({ tytul: 'Zajęcia zarezerwowane', termin: pelny(t), tresc: 'Termin jest zapisany w kalendarzu korepetytora. Do zobaczenia!', nie: 'Gotowe' });
      odswiez(u);
    },
  });
}

function oknoOdwolania(u, z) {
  const p = procentOplaty(z.start);
  pokazOkno({
    tytul: p ? 'Uwaga, rezygnacja jest płatna' : 'Odwołać zajęcia?', termin: pelny(z), ostrzezenie: !!p,
    tresc: p ? `Do zajęć zostało mniej niż ${p === 50 ? 12 : 6} godzin. Jeśli je odwołasz, musisz zapłacić ${doZaplaty(p)} za zajęcia.`
      : 'Do zajęć zostało co najmniej 12 godzin, więc nic nie płacisz.',
    tak: p ? 'Odwołaj i zapłacę' : 'Odwołaj zajęcia', nie: 'Zostaw zajęcia',
    akcja: async () => {
      const o = await zapytaj({ akcja: 'odwolaj', ...u, id: z.id, procent: p });
      const info = o.powiadomiono ? 'Korepetytor dostał maila o rezygnacji.'
        : 'Nie udało się wysłać maila do korepetytora, więc daj mu znać osobiście.';
      pokazOkno({
        tytul: 'Zajęcia odwołane', termin: pelny(z), ostrzezenie: !!o.procent, nie: 'Gotowe',
        tresc: (o.procent ? `Do zapłaty: ${opisOplaty(o.procent)}. ` : 'Rezygnacja jest bez opłaty. ') + info,
      });
      odswiez(u);
    },
  });
}

// ---------- start ----------
$('uczen').addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = uczen();
  if (!u || !polacz) return;
  const b = e.submitter || $('uczen').querySelector('button');
  b.disabled = true;
  try { await pokazMoje(u); } catch (blad) { $('uczen-blad').textContent = blad.message; }
  b.disabled = false;
});
// Po zmianie nazwiska lista poprzedniej osoby znika.
$('uczen').addEventListener('input', () => { $('moje').hidden = true; $('uczen-blad').textContent = ''; });
$('wstecz').onclick = () => zmienMiesiac(-1);
$('dalej').onclick = () => zmienMiesiac(1);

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
