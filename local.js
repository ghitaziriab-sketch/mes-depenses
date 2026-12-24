// Stockage sur l'appareil : rien n'est envoyé sur internet.
(function () {
  'use strict';
  var KEY = 'mes-depenses:v1', DUE = 'mes-depenses:sauvegarde', subs = [];
  function all() { var t = localStorage.getItem(KEY); return t ? JSON.parse(t) : {}; }
  function snap() { var d = all(); return { metadata: { fromCache: false }, docs: Object.keys(d).map(function (id) { return { id: id, data: function () { return Object.freeze(Object.assign({}, d[id])); } }; }) }; }
  function fire() { subs.forEach(function (f) { f(snap()); }); }
  function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { throw { code: 'quota_exceeded' }; } fire(); }
  function change(f) { return new Promise(function (ok, no) { try { var d = all(); f(d); save(d); ok(); } catch (e) { no(e.code ? e : { code: 'unavailable' }); } }); }
  var db = { collection: function () { return {
    doc: function (id) { return { set: function (x) { return change(function (d) { d[id] = JSON.parse(JSON.stringify(x)); }); }, delete: function () { return change(function (d) { delete d[id]; }); } }; },
    onSnapshot: function (f, bad) { try { snap(); } catch (e) { setTimeout(bad, 0); return; } subs.push(f); setTimeout(function () { f(snap()); }, 0); }
  }; } };
  window.addEventListener('storage', function (e) { if (e.key === KEY) fire(); });
  var phone = matchMedia('(pointer:coarse)').matches;
  function give(o) {
    var type = /json$/.test(o.filename) ? 'application/json' : 'text/csv', file = new File([o.data], o.filename, { type: type });
    if (phone && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file] }).catch(function (e) { throw { code: e.name === 'AbortError' ? 'declined' : 'unavailable' }; });
    var a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = o.filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); return Promise.resolve();
  }
  window.claude = { use: function (n) { return Promise.resolve(n === 'db' ? db : n === 'user' ? { id: function () { return Promise.resolve('local'); } } : n === 'downloads' ? { save: give } : null); } };

  window.Backup = {
    count: function () { return Object.keys(all()).length; },
    save: function (day) { return give({ filename: 'mes-depenses-sauvegarde-' + day + '.json', data: JSON.stringify({ app: 'mes-depenses', v: 1, date: day, docs: all() }) }).then(function () { try { localStorage.setItem(DUE, day); } catch (e) { } }); },
    read: function (file) { return file.text().then(function (t) {
      var x; try { x = JSON.parse(t); } catch (e) { x = null; }
      var ok = x && x.app === 'mes-depenses' && x.docs && typeof x.docs === 'object' && !Array.isArray(x.docs) && x.docs.settings && Array.isArray(x.docs.settings.accounts) && Array.isArray(x.docs.settings.cats) && Object.keys(x.docs).every(function (k) { var d = x.docs[k]; return d && typeof d === 'object' && typeof d.k === 'string' && (d.k !== 'tx' || (/^\d{4}-\d\d-\d\d$/.test(d.date) && isFinite(d.amount))); });
      if (!ok) throw new Error('Ce fichier n’est pas une sauvegarde de Mes dépenses.'); return x;
    }); },
    restore: function (x) { save(x.docs); },
    last: function () { try { return localStorage.getItem(DUE) || ''; } catch (e) { return ''; } }
  };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
})();
