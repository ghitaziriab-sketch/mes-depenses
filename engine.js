// Calculs du site : à partir des opérations et des réglages, tout le reste se déduit.
const Engine = (() => {
  const DAY = 864e5;
  const num = iso => Date.parse(iso) / DAY;            // jour civil -> entier
  const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
  const sum = a => a.reduce((p, c) => p + c, 0);
  const avg = a => a.length ? sum(a) / a.length : 0;
  const MONTHLY = ['Logement', 'Cantine', 'Voiture - assurance', 'Gardiennage', 'Abonnement', 'Facture Téléphone'];

  const addMonth = (n, k) => {
    const d = new Date(n * DAY), y = d.getUTCFullYear(), m = d.getUTCMonth() + k;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(d.getUTCDate(), last)) / DAY;
  };
  const firstOf = n => { const d = new Date(n * DAY); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / DAY; };

  // Un « mois » va d'un salaire au suivant. Un salaire reçu à partir du 16 ouvre le mois d'après.
  function periods(txs, salaryCat) {
    const pays = txs.filter(t => t.type === 'Revenu' && t.cat === salaryCat).map(t => num(t.date)).sort((a, b) => a - b);
    const opened = p => firstOf(addMonth(firstOf(p - 15), 1));
    const label = n => { const p = pays.filter(x => x <= n).pop(); return p === undefined ? firstOf(n) : opened(p); };
    const start = m => { const p = pays.find(x => opened(x) === m); return p === undefined ? null : p; };
    const range = (m, today) => {
      const s = start(m), next = start(addMonth(m, 1));
      const end = next !== null ? next - 1 : s !== null ? Math.max(today, addMonth(s, 1) - 1) : addMonth(m, 1) - 1;
      return { start: s === null ? m : s, end };
    };
    return { label, range };
  }

  function prep(set, docs) {
    const curOf = {}, savings = {}, needOf = {};
    set.accounts.forEach(a => { curOf[a.name] = a.cur; savings[a.name] = !!a.savings; });
    set.cats.forEach(c => { needOf[c.name] = c.need || ''; });
    const mad = t => t.amount * (curOf[t.acc] === 'GBP' ? (t.rate || set.fx) : 1);
    const txs = docs.filter(d => d.k === 'tx').map(t => ({ ...t, n: num(t.date), mad: mad(t) }))
      .sort((a, b) => a.n - b.n || (a.ts || 0) - (b.ts || 0));
    const P = periods(txs, set.salaryCat);
    txs.forEach(t => { t.m = P.label(t.n); });
    return { curOf, savings, needOf, txs, P };
  }

  function compute(set, docs, todayIso) {
    const today = num(todayIso), { curOf, savings, needOf, txs, P } = prep(set, docs);

    // soldes
    const bal = {};
    set.accounts.forEach(a => { bal[a.name] = a.open || 0; });
    txs.forEach(t => {
      if (t.type === 'Revenu') bal[t.acc] += t.amount;
      if (t.type === 'Dépense') bal[t.acc] -= t.amount;
      if (t.type === 'Transfert') { bal[t.acc] -= t.amount; bal[t.to] += t.recv || t.amount; }
    });
    const accounts = set.accounts.map(a => ({ name: a.name, cur: a.cur, balance: Math.round(bal[a.name] * 100) / 100 }));

    // mois en cours
    const M = P.label(today), R = P.range(M, today), total = R.end - R.start + 1, elapsed = Math.min(R.end, today) - R.start + 1;
    const of = (m, type) => sum(txs.filter(t => t.m === m && t.type === type).map(t => t.mad));
    const cur = txs.filter(t => t.m === M), spentTx = cur.filter(t => t.type === 'Dépense');
    const income = of(M, 'Revenu'), spent = of(M, 'Dépense');
    const by = k => sum(spentTx.filter(t => (t.need || needOf[t.cat]) === k).map(t => t.mad));
    const daily = Array(Math.max(0, elapsed)).fill(0);
    spentTx.forEach(t => { const i = t.n - R.start; if (i >= 0 && i < daily.length) daily[i] += t.mad; });
    const cats = set.cats.filter(c => c.group === 'Dépense').map(c => ({ name: c.name, budget: c.budget || 0, spent: sum(spentTx.filter(t => t.cat === c.name).map(t => t.mad)) }))
      .filter(c => c.spent || c.budget);
    const months = [...new Set(txs.map(t => t.m))].sort((a, b) => a - b).slice(-6)
      .map(m => ({ id: m, m: new Date(m * DAY).getUTCMonth() + 1, income: of(m, 'Revenu'), spent: of(m, 'Dépense') }));
    const flow = t => t.type === 'Transfert' ? (savings[t.to] ? 1 : 0) - (savings[t.acc] ? 1 : 0) : 0;
    const saved = sum(cur.map(t => flow(t) * t.mad));
    const days = Math.max(0, R.end - today + 1), left = income - spent - set.target;
    const dash = { start: iso(R.start), total, elapsed, daily, cats, months, income, spent, needs: by('Besoin'), wants: by('Envie'), target: set.target };

    const goals = set.goals.map(g => ({ name: g.name, target: g.target, plan: g.plan, saved: (g.prior || 0) + sum(txs.filter(t => t.fund === g.name).map(t => t.type === 'Dépense' && savings[t.acc] ? -t.mad : flow(t) * t.mad)) }));

    // habitudes : catégories fréquentes, raccourcis, mémoire du mode smart
    const used = {}, seen = {}, recentTx = txs.slice(-400);
    recentTx.forEach(t => {
      if (t.cat) used[t.cat] = (used[t.cat] || 0) + 1;
      if (t.type !== 'Dépense' || !t.desc || !t.cat) return;
      const key = t.desc.toLowerCase() + '|' + t.cat, q = seen[key] || (seen[key] = { desc: t.desc, cat: t.cat, count: 0 });
      q.count++; q.acc = t.acc; q.type = 'Dépense';
    });
    const habits = Object.values(seen).sort((a, b) => b.count - a.count);
    const orderedCats = set.cats.map((c, i) => ({ name: c.name, group: c.group, i })).sort((a, b) => (used[b.name] || 0) - (used[a.name] || 0) || a.i - b.i);
    const view = t => ({ id: t.id, iso: t.date, date: t.date.slice(8) + '/' + t.date.slice(5, 7), type: t.type, desc: t.desc || '', cat: t.cat || '', acc: t.acc, to: t.to || '', amount: t.amount, recv: t.recv || 0, cur: curOf[t.acc] });
    const all = txs.slice().reverse().map(view);
    const pay = txs.filter(t => t.cat === set.salaryCat).pop();

    return {
      accounts, cats: orderedCats, left, perDay: days ? Math.max(0, left) / days : 0, days, all, recent: all.slice(0, 15),
      quick: habits.filter(q => q.count >= 3).slice(0, 6), memo: habits.slice(0, 200), salary: pay ? pay.amount : 0,
      dash, goals, saved, fx: set.fx, forecast: forecast(set, docs, txs, R, today), game: game(set, docs, txs, months, M, today), month: M, loans: loans(docs)
    };
  }

  // Journée habituelle (achats exceptionnels lissés) + factures mensuelles pas encore vues
  function forecast(set, docs, txs, R, today) {
    const skip = docs.filter(d => d.k === 'ignore').map(d => d.desc), once = docs.filter(d => d.k === 'skip').map(d => d.key);
    const days = {}, last = {}, cats = {};
    let first = today;
    txs.filter(t => t.n <= today).forEach(t => {
      const bill = t.type === 'Dépense' && MONTHLY.includes(t.cat), side = t.type === 'Revenu' && t.cat !== set.salaryCat && t.cat !== 'Autre revenu';
      if (bill || side) last[t.type + '|' + t.cat + '|' + (side ? '' : (t.desc || '').toLowerCase())] = t;
      if (t.type !== 'Dépense') return;
      first = Math.min(first, t.n);
      if (bill || t.oneoff) return;
      if (t.n < today && t.n >= today - 56) { days[t.n] = (days[t.n] || 0) + t.mad; if (t.n >= today - 28) cats[t.cat] = (cats[t.cat] || 0) + t.mad; }
    });
    const list = [], we = [], wk = [];
    for (let i = Math.max(first, today - 56); i < today; i++) {
      const x = days[i] || 0, w = new Date(i * DAY).getUTCDay();
      list.push(x); (w === 0 || w >= 5 ? we : wk).push(x);
    }
    const o = list.slice().sort((a, b) => a - b), q = p => o.length ? o[Math.floor(p * (o.length - 1))] : 0;
    const cap = q(.75) + 1.5 * (q(.75) - q(.25)), c = list.map(v => Math.min(v, cap)), mean = avg(c), sd = Math.sqrt(avg(c.map(v => (v - mean) ** 2)));
    const left = Math.max(0, R.end - today), soon = [];
    let monthly = 0;
    Object.values(last).forEach(b => {
      const name = b.desc || b.cat;
      if (skip.includes(name.toLowerCase())) return;
      if (b.type === 'Dépense' && b.n >= today - 40) monthly += b.mad;
      const due = addMonth(b.n, 1);
      if (b.n < R.start && due >= today - 10 && due <= R.end && !once.includes(name.toLowerCase() + ' ' + iso(due)))
        soon.push({ desc: name, cat: b.cat, type: b.type, acc: b.acc, raw: b.amount, amount: b.mad, last: b.date, due: iso(due) });
    });
    return { ready: list.length >= 10, n: list.length, mean, daily: mean * left, margin: sd * Math.sqrt(left) * .8, left, soon, next: mean * 30 + monthly,
      expected: set.expected || 0, weekend: avg(we), week: avg(wk), cats, catDays: Math.min(28, list.length) };
  }

  // Points pour chaque jour suivi, jamais pour une dépense de plus.
  // Joker : un jour oublié ne casse pas la série. 1 au départ, +1 tous les 10 jours notés, 2 au maximum.
  function game(set, docs, txs, months, M, today) {
    const seen = new Set(txs.map(t => t.n).concat(docs.filter(d => d.k === 'day').map(d => num(d.date))).filter(n => n <= today));
    const lastBy = {}, order = [...seen].sort((a, b) => a - b), saved = [];
    let run = 0, best = 0, prev = null, jokers = 1, spentToday = 0;
    order.forEach((n, i) => {
      if (prev !== null && n - prev === 2 && jokers > 0) { jokers--; saved.push(iso(n - 1)); run++; }
      else run = prev !== null && n === prev + 1 ? run + 1 : 1;
      prev = n; best = Math.max(best, run);
      if ((i + 1) % 10 === 0) jokers = Math.min(2, jokers + 1);
    });
    const gap = prev === null ? 99 : today - prev, streak = gap <= 1 || (gap === 2 && jokers > 0) ? run : 0;
    txs.forEach(t => { if (t.type === 'Dépense' && t.n <= today) { lastBy[t.cat] = t.date; if (t.n === today) spentToday += t.mad; } });
    const good = months.filter(m => m.id < M && m.income > m.spent).length;
    const now = week(set, txs, seen, today, today);
    let won = 0;
    for (let w = Math.max(num(set.since || '2026-12-21'), today - 7 * 104); w + 6 < today; w += 7) won += week(set, txs, seen, w, today).list.filter(c => c.state === 'won').length;
    return { today: iso(today), done: seen.has(today), streak, best, days: seen.size, good, won, jokers, saved,
      xp: seen.size * 20 + good * 100 + won * 50, spentToday, lastBy, week: now };
  }

  // Défis de la semaine (lundi à dimanche), calés sur les 8 semaines qui précèdent
  function week(set, txs, seen, day, today) {
    const mon = day - (new Date(day * DAY).getUTCDay() + 6) % 7, sun = mon + 6;
    const every = t => t.type === 'Dépense' && !t.oneoff && !MONTHLY.includes(t.cat);
    const past = txs.filter(t => every(t) && t.n < mon && t.n >= mon - 56), first = txs.length ? Math.max(mon - 56, txs[0].n) : mon, span = mon - first;
    if (span < 14) return { start: iso(mon), end: iso(sun), list: [] };
    const isWe = n => { const w = new Date(n * DAY).getUTCDay(); return w === 0 || w >= 5; };
    let weDays = 0; for (let n = first; n < mon; n++) if (isWe(n)) weDays++;
    const cur = txs.filter(t => every(t) && t.n >= mon && t.n <= Math.min(sun, today)), over = today > sun, r50 = x => Math.max(50, Math.round(x / 50) * 50), list = [];
    const capped = (id, title, cap, spent, open) => list.push({ id, title, cap, spent, open, state: spent > cap ? 'lost' : over ? 'won' : 'on' });
    capped('we', 'Week-end malin', r50(sum(past.filter(t => isWe(t.n)).map(t => t.mad)) / Math.max(1, weDays) * 3 * .75), sum(cur.filter(t => isWe(t.n)).map(t => t.mad)), today >= mon + 4);
    let zero = 0; for (let n = mon; n <= Math.min(sun, over ? sun : today - 1); n++) if (seen.has(n) && !cur.some(t => t.n === n)) zero++;
    list.push({ id: 'zero', title: '2 jours sans dépense', cap: 2, spent: zero, open: true, state: zero >= 2 ? 'won' : over ? 'lost' : 'on' });
    const by = {}; past.forEach(t => { by[t.cat] = (by[t.cat] || 0) + t.mad; });
    const top = set.cats.filter(c => c.need === 'Envie' && c.name !== 'Autre' && by[c.name]).sort((a, b) => by[b.name] - by[a.name])[0];
    if (top) capped('cat', top.name + ' léger', r50(by[top.name] / span * 7 * .7), sum(cur.filter(t => t.cat === top.name).map(t => t.mad)), true);
    return { start: iso(mon), end: iso(sun), list };
  }

  const loans = docs => docs.filter(d => d.k === 'loan').map(l => { const back = sum((l.paid || []).map(p => p.amount)); return { ...l, back, rest: Math.max(0, Math.round((l.amount - back) * 100) / 100) }; })
    .sort((a, b) => (b.rest > 0) - (a.rest > 0) || (a.date < b.date ? -1 : 1));

  // Bilan d'un mois (de salaire à salaire)
  function review(set, docs, m, todayIso) {
    const today = num(todayIso), { txs, P } = prep(set, docs), R = P.range(m, today), of = (x, type) => txs.filter(t => t.m === x && t.type === type);
    const out = of(m, 'Dépense'), spent = sum(out.map(t => t.mad)), income = sum(of(m, 'Revenu').map(t => t.mad)), first = txs.length ? txs[0].n : today;
    const by = x => { const o = {}; of(x, 'Dépense').forEach(t => { o[t.cat] = (o[t.cat] || 0) + t.mad; }); return o; };
    const now = by(m), before = by(addMonth(m, -1)), end = Math.min(R.end, today), from = Math.max(R.start, first), days = Math.max(1, end - from + 1);
    const prevR = P.range(addMonth(m, -1), today), comparable = first <= prevR.start && from === R.start;
    const bud = set.cats.filter(c => c.group === 'Dépense' && c.budget).map(c => ({ name: c.name, budget: c.budget, spent: now[c.name] || 0 }));
    const used = new Set(out.map(t => t.n)), we = sum(out.filter(t => [0, 5, 6].includes(new Date(t.n * DAY).getUTCDay())).map(t => t.mad));
    return { m, start: iso(from), end: iso(R.end), closed: R.end < today, partial: from > R.start || (R.start === m && first > m), days, income, spent, net: income - spent, target: set.target,
      over: bud.filter(c => c.spent > c.budget).sort((a, b) => b.spent - b.budget - a.spent + a.budget), held: bud.filter(c => c.spent && c.spent <= c.budget).sort((a, b) => a.spent / a.budget - b.spent / b.budget),
      cats: Object.entries(now).map(([name, v]) => ({ name, spent: v, prev: comparable ? before[name] || 0 : null })).sort((a, b) => b.spent - a.spent),
      biggest: out.slice().sort((a, b) => b.mad - a.mad)[0] || null, zero: days - [...used].filter(n => n >= from && n <= end).length, weekend: spent ? we / spent : 0, prevSpent: comparable ? sum(Object.values(before)) : null };
  }

  const starter = () => ({
    k: 'settings', fx: 12.5, target: 0, expected: 0, salaryCat: 'Salaire',
    accounts: [{ name: 'Banque', cur: 'MAD', open: 0 }, { name: 'Espèces', cur: 'MAD', open: 0 }, { name: 'Épargne', cur: 'MAD', open: 0, savings: true }],
    cats: [['Courses', 'Besoin'], ['Restaurants & cafés', 'Envie'], ['Transport', 'Besoin'], ['Carburant', 'Besoin'], ['Péage', 'Besoin'], ['Logement', 'Besoin'], ['Shopping', 'Envie'], ['Beauté & soins', 'Envie'], ['Santé', 'Besoin'], ['Loisirs', 'Envie'], ['Abonnement', 'Envie'], ['Autre', 'Envie']]
      .map(([name, need]) => ({ name, group: 'Dépense', need, budget: 0 })).concat([{ name: 'Salaire', group: 'Revenu' }, { name: 'Autre revenu', group: 'Revenu' }]),
    goals: []
  });

  return { compute, review, starter };
})();
if (typeof module !== 'undefined') module.exports = Engine;
