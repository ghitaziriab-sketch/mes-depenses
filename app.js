// Écrans propres à la version installée : sauvegarde, restauration, installation.
(function () {
  'use strict';
  function restore(done) {
    picker('.json,application/json', false, function (f) { Backup.read(f[0]).then(function (x) {
      var n = Object.keys(x.docs).filter(function (k) { return x.docs[k].k === 'tx'; }).length;
      sheet('Restaurer cette sauvegarde ?', function (b) {
        el('p', '', n + ' opérations, sauvegardées le ' + String(x.date || '').split('-').reverse().join('/') + '.', b);
        if (Backup.count()) el('p', 'hint', 'Elle remplacera tout ce qui est noté sur cet appareil.', b);
        big(b, 'Restaurer', function () { try { Backup.restore(x); } catch (e) { return note('Pas assez de place sur cet appareil.'); } sheetEl.close(); if (done) done(); say('Sauvegarde restaurée'); });
      });
    }, function (e) { sheet('Restauration impossible', function (b) { el('p', '', e.message || 'Fichier illisible.', b); }); }); });
  }
  function keep() { Backup.save(today()).then(function () { say('Sauvegarde prête'); if (D) draw(); }, function (e) { if (!e || e.code !== 'declined') say('Sauvegarde impossible ici.', true); }); }

  var settings0 = settings; settings = function () {
    settings0(); var b = el('section', 'box', null, $('set'));
    el('h2', '', 'Sauvegarde', b); el('p', 'hint', 'Tes données sont seulement sur cet appareil. Si tu perds ton téléphone ou supprimes l’appli, seule une sauvegarde permet de les retrouver.', b);
    big(b, 'Sauvegarder dans un fichier', keep, 'wide'); big(b, 'Restaurer une sauvegarde', function () { restore(settings); }, 'wide');
  };
  var quests1 = quests; quests = function () {
    quests1(); var l = Backup.last(), n = D.all.length; if (n < 10 || (l && (Date.parse(today()) - Date.parse(l)) / 864e5 < 14)) return;
    var b = $('quests'), at = b.children[1] || null; quest(b, '\u{1F4BE}', 'Sauvegarde tes données', l ? 'Dernière : le ' + l.slice(8) + '/' + l.slice(5, 7) : 'Aucune sauvegarde pour l’instant', null, false, btn('', 'Faire', null, keep)); b.insertBefore(b.lastChild, at);
  };

  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), app = navigator.standalone || matchMedia('(display-mode:standalone)').matches;
  var r = el('button', 'wide', 'J’ai déjà une sauvegarde', $('wait')); r.onclick = function () { restore(); };
  if (ios && !app) { var p = el('p', 'install', '', null); p.textContent = '\u{1F4F2} Installe d’abord l’appli : dans Safari, touche Partager, puis « Sur l’écran d’accueil ». Ouvre-la ensuite avec son icône, car ce qui est noté ici ne la suivra pas.'; $('wait').insertBefore(p, $('wB')); }
  if (D) draw();
})();
