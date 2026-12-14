// AtelierMesures v2 — admin, espace atelier, page cliente finale.
// Moteur de mesures : MediaPipe pose + segmentation + géométrie + ratios
// anthropométriques, 100 % dans le navigateur.
//
// CONFIDENTIALITÉ PHOTOS (promesse affichée, techniquement vraie) :
// - les photos ne vivent qu'en mémoire (objets Image + aperçus DOM éphémères) ;
// - elles ne sont JAMAIS écrites dans localStorage, ni dans une fiche, ni exportées ;
// - clearPhotos() les libère dès l'enregistrement des mesures (ou à l'abandon du flux) ;
// - seules les mesures (chiffres) et métadonnées sont persistées.
//
// COUCHE DONNÉES : tout passe par l'objet DB ci-dessous (localStorage).
// Pour brancher un backend plus tard : remplacer les méthodes de DB par des
// appels API (auth réelle, base de données, synchronisation multi-appareils)
// sans toucher au reste de l'interface ni au moteur de calcul.

const $ = id => document.getElementById(id);
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const slugify = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'atelier';

const PLANS = {
  essai:   { nom: 'Essai',   prix: 0,  limiteMois: 10 },
  atelier: { nom: 'Atelier', prix: 39, limiteMois: 100 },
  pro:     { nom: 'Pro',     prix: 79, limiteMois: Infinity }
};
const MESURES_DISPONIBLES = ['Tour de poitrine','Tour de taille','Tour de hanches','Largeur d\'épaules',
  'Longueur de manche','Longueur dos','Entrejambe','Tour de cou','Tour de bras'];
const STATUTS = { 'a-valider': 'À valider', 'validee': 'Validée', 'en-confection': 'En confection', 'livree': 'Livrée' };
const statutLabel = st => STATUTS[st] || st;
const ADMIN_PIN_DEMO = '1234'; // démo uniquement — vraie auth côté serveur en production

// ---------- Couche données (localStorage) ----------
const DB = {
  K_ATELIERS: 'ateliermesures_ateliers_v2',
  K_FICHES: 'ateliermesures_fiches_v2',
  K_V1: 'ateliermesures_fiches_v1',
  read(key) {
    try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : [] }
    catch { console.warn('Données locales corrompues ignorées :', key); return [] }
  },
  write(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); return true }
    catch (e) {
      console.error('Stockage local plein ou indisponible', e);
      if (typeof toast === 'function') toast('Stockage du navigateur plein ou bloqué : exportez vos fiches puis supprimez les anciennes.', 'error');
      return false;
    }
  },
  ateliers() { return this.read(this.K_ATELIERS) },
  saveAteliers(a) { this.write(this.K_ATELIERS, a) },
  fiches() { return this.read(this.K_FICHES) },
  saveFiches(f) { this.write(this.K_FICHES, f) },
  atelierById(id) { return this.ateliers().find(a => a.id === id) },
  atelierBySlug(slug) { return this.ateliers().find(a => a.slug === slug) },
  atelierByEmail(email) { return this.ateliers().find(a => a.email === email.toLowerCase()) },
  fichesAtelier(id) { return this.fiches().filter(f => f.atelierId === id) },
  addFiche(fiche) { const f = this.fiches(); f.unshift(fiche); this.saveFiches(f); },
  updateFiche(id, patch) {
    const f = this.fiches(); const x = f.find(y => y.id === id);
    if (x) { Object.assign(x, patch); this.saveFiches(f); }
  },
  deleteFiche(id) { this.saveFiches(this.fiches().filter(x => x.id !== id)) }
};

async function hashPassword(pw) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ateliermesures:' + pw));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Migration v1 → v2 : les fiches existantes sont rattachées à un atelier démo
// par défaut, jamais perdues.
async function migrate() {
  const v1 = DB.read(DB.K_V1);
  if (!v1.length || DB.fiches().length) return;
  let demo = DB.atelierBySlug('demo');
  if (!demo) {
    demo = await makeAtelier({ nom: 'Atelier Démo', email: 'demo@ateliermesures.fr', password: 'demo1234',
      specialite: 'Robes et abayas', plan: 'atelier', slug: 'demo' });
    const a = DB.ateliers(); a.push(demo); DB.saveAteliers(a);
  }
  DB.saveFiches(v1.map(f => ({ ...f, atelierId: demo.id, origine: f.origine || 'atelier' })));
}

async function makeAtelier({ nom, email, password, specialite, plan = 'essai', slug }) {
  const ateliers = DB.ateliers();
  let s = slug || slugify(nom);
  if (ateliers.some(a => a.slug === s)) s = s + '-' + Math.random().toString(36).slice(2, 5);
  return {
    id: uid('atl'), nom, slug: s, email: email.toLowerCase(),
    passwordHash: await hashPassword(password),
    specialite: specialite || 'Retouches et sur-mesure',
    plan, statut: 'actif', createdAt: new Date().toISOString(),
    settings: { aisanceDefaut: 'normal', mesures: [...MESURES_DISPONIBLES] }
  };
}

// ---------- Données de démonstration ----------
async function seedDemo() {
  if (!DB.atelierBySlug('demo')) {
    const demo = await makeAtelier({ nom: 'Atelier Lumière (démo)', email: 'demo@ateliermesures.fr',
      password: 'demo1234', specialite: 'Robes et abayas', plan: 'atelier', slug: 'demo' });
    const a = DB.ateliers(); a.push(demo); DB.saveAteliers(a);
  }
  if (!DB.atelierBySlug('maison-zayna')) {
    const z = await makeAtelier({ nom: 'Maison Zayna (démo)', email: 'contact@maison-zayna.example',
      password: 'demo1234', specialite: 'Mariage', plan: 'pro', slug: 'maison-zayna' });
    const a = DB.ateliers(); a.push(z); DB.saveAteliers(a);
  }
  const demo = DB.atelierBySlug('demo'), zayna = DB.atelierBySlug('maison-zayna');
  if (DB.fiches().some(f => f.id.startsWith('seed-'))) return demo;
  const m = (label, valeur, confiance = 'moyenne', source = 'photo face+profil') => ({ label, valeur, confiance, source });
  const base = (poit, tail, hanch, ep, manche, dos, entre) => [
    m('Tour de poitrine', poit), m('Tour de taille', tail), m('Tour de hanches', hanch),
    m('Largeur d\'épaules', ep, 'haute', 'points du corps'), m('Longueur de manche', manche, 'haute', 'points du corps'),
    m('Longueur dos', dos), m('Entrejambe', entre, 'haute', 'points du corps'),
    m('Tour de cou', 34, 'basse', 'estimation'), m('Tour de bras', 29, 'basse', 'estimation')];
  const daysAgo = d => new Date(Date.now() - d * 864e5).toISOString();
  const seeds = [
    { atelierId: demo.id, nom: 'Sara Benali', tel: '06 12 34 56 78', taille: 165, poids: 62, piece: 'Abaya', coupe: 'fluide', statut: 'validee', date: daysAgo(2), origine: 'cliente', mesures: base(94, 76, 101, 39, 59, 41, 74) },
    { atelierId: demo.id, nom: 'Léa Martin', tel: '06 98 76 54 32', taille: 172, poids: 68, piece: 'Robe', coupe: 'ajuste', statut: 'a-valider', date: daysAgo(1), origine: 'cliente', mesures: base(90, 70, 97, 40, 61, 43, 79) },
    { atelierId: demo.id, nom: 'Nadia Cherif', tel: '', taille: 160, poids: null, piece: 'Robe de mariée', coupe: 'normal', statut: 'a-valider', date: daysAgo(9), origine: 'atelier', mesures: base(92, 72, 99, 38, 57, 40, 72) },
    { atelierId: demo.id, nom: 'Emma Petit', tel: '07 11 22 33 44', taille: 168, poids: 59, piece: 'Pantalon', coupe: 'ajuste', statut: 'validee', date: daysAgo(38), origine: 'atelier', mesures: base(86, 66, 93, 38, 60, 42, 77) },
    { atelierId: demo.id, nom: 'Yasmine Diallo', tel: '', taille: 175, poids: 71, piece: 'Manteau', coupe: 'fluide', statut: 'validee', date: daysAgo(72), origine: 'cliente', mesures: base(98, 80, 105, 42, 63, 44, 81) },
    { atelierId: zayna.id, nom: 'Inès Fabre', tel: '06 55 44 33 22', taille: 163, poids: 57, piece: 'Robe de mariée', coupe: 'ajuste', statut: 'validee', date: daysAgo(4), origine: 'cliente', mesures: base(88, 67, 94, 37, 58, 40, 73) },
    { atelierId: zayna.id, nom: 'Chloé Roux', tel: '', taille: 170, poids: 64, piece: 'Costume', coupe: 'normal', statut: 'a-valider', date: daysAgo(20), origine: 'atelier', mesures: base(91, 73, 98, 41, 62, 43, 78) },
    { atelierId: zayna.id, nom: 'Meryem Alaoui', tel: '07 66 77 88 99', taille: 167, poids: 66, piece: 'Abaya', coupe: 'tres-ample', statut: 'validee', date: daysAgo(105), origine: 'cliente', mesures: base(96, 79, 103, 40, 60, 42, 76) }
  ];
  seeds.forEach((s, i) => DB.addFiche({ id: 'seed-' + i, notes: '', ...s }));
  return demo;
}

// ---------- Session ----------
const Session = {
  get() { try { return JSON.parse(sessionStorage.getItem('ateliermesures_session')) } catch { return null } },
  set(v) { sessionStorage.setItem('ateliermesures_session', JSON.stringify(v)) },
  clear() { sessionStorage.removeItem('ateliermesures_session') }
};

// ---------- Mode page cliente (?atelier=slug) ----------
const params = new URLSearchParams(location.search);
const publicSlug = params.get('atelier');
const publicNom = params.get('nom');
const isPublic = !!publicSlug;
const isTestRoute = !isPublic && params.get('test') === '1';
let publicAtelier = null; // résolu localement si l'atelier existe sur cet appareil

// ---------- Navigation ----------
let currentView = 'auth';
function showView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  $('view-' + name).classList.add('active');
  document.querySelectorAll('#main-nav .navbtn').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  $('demo-banner').classList.toggle('hidden', BACKEND.on || isPublic || ['auth','landing','legal','onboarding','test'].includes(name) || flowMode === 'test');
  if (name === 'dashboard') renderDashboard();
  if (name === 'admin') renderAdmin();
  if (name === 'parametres') { renderSettings(); renderCalibration(); }
  window.scrollTo(0, 0);
}
function renderNav() {
  const s = Session.get(), nav = $('main-nav');
  if (isPublic || isTestRoute || !s) { nav.innerHTML = ''; $('brand-sub').textContent = ''; return; }
  if (s.role === 'admin') {
    $('brand-sub').textContent = '· Admin';
    nav.innerHTML = `<button class="navbtn" data-view="admin">Admin</button>
      <button class="navbtn" id="nav-logout">Se déconnecter</button>`;
  } else {
    const a = DB.atelierById(s.atelierId);
    $('brand-sub').textContent = a ? '· ' + a.nom : '';
    nav.innerHTML = `<button class="navbtn" data-view="dashboard">Mon atelier</button>
      <button class="navbtn primary" id="nav-nouvelle">+ Nouvelle mesure</button>
      <button class="navbtn" data-view="parametres">Paramètres</button>
      <button class="navbtn" id="nav-logout">Se déconnecter</button>`;
    $('nav-nouvelle').addEventListener('click', () => startFlow('atelier'));
  }
  nav.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  $('nav-logout').addEventListener('click', async () => { if (BACKEND.on) await apiCall('auth.php?action=logout', { method: 'POST' }).catch(() => {}); Session.clear(); clearPhotos(); renderNav(); showView('landing'); toast('Vous êtes déconnecté.'); });
}

// ---------- Auth ----------
document.querySelectorAll('.auth-tab').forEach(t => t.addEventListener('click', () => {
  document.querySelectorAll('.auth-tab').forEach(x => x.classList.toggle('active', x === t));
  ['atelier', 'inscription', 'admin'].forEach(k => $('auth-' + k).classList.toggle('hidden', k !== t.dataset.auth));
  $('auth-error').classList.add('hidden');
}));
function authError(msg) { const e = $('auth-error'); e.textContent = msg; e.classList.remove('hidden'); }

$('btn-login').addEventListener('click', async () => {
  const email = $('login-email').value.trim().toLowerCase(), pw = $('login-password').value;
  if (BACKEND.on) return remoteLogin(email, pw);
  const a = DB.atelierByEmail(email);
  if (!a || a.passwordHash !== await hashPassword(pw))
    return authError('Email ou mot de passe incorrect. Pas encore de compte ? Créez votre atelier, ou lancez la démo.');
  if (a.statut === 'suspendu') return authError('Ce compte atelier est suspendu. Contactez l\'administrateur.');
  Session.set({ role: 'atelier', atelierId: a.id }); renderNav(); showView('dashboard');
});
$('btn-register').addEventListener('click', async () => {
  const nom = $('reg-nom').value.trim(), email = $('reg-email').value.trim().toLowerCase(), pw = $('reg-password').value;
  if (BACKEND.on) return remoteRegister(nom, email, pw, $('reg-specialite').value);
  if (!nom) return authError('Indiquez le nom de votre atelier.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return authError('Indiquez un email valide.');
  if (pw.length < 6) return authError('Mot de passe : 6 caractères minimum.');
  if (DB.atelierByEmail(email)) return authError('Un compte existe déjà avec cet email sur cet appareil. Connectez-vous.');
  const a = await makeAtelier({ nom, email, password: pw, specialite: $('reg-specialite').value, plan: 'essai' });
  const all = DB.ateliers(); all.push(a); DB.saveAteliers(all);
  Session.set({ role: 'atelier', atelierId: a.id }); renderNav(); startOnboarding(a);
});
$('btn-admin-login').addEventListener('click', () => {
  if (BACKEND.on) return remoteLogin($('admin-email').value.trim().toLowerCase(), $('admin-pin').value);
  if ($('admin-pin').value !== ADMIN_PIN_DEMO) return authError('Code PIN incorrect (démo : 1234).');
  Session.set({ role: 'admin' }); renderNav(); showView('admin');
});
$('btn-seed-demo').addEventListener('click', async () => {
  const demo = await seedDemo();
  Session.set({ role: 'atelier', atelierId: demo.id }); renderNav(); showView('dashboard');
});

// ---------- Helpers fiches ----------
const thisMonth = f => { const d = new Date(f.date), n = new Date(); return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear() };
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
function exportCsv(fiches, filename) {
  if (!fiches.length) return alert('Aucune fiche à exporter.');
  const labels = [...new Set(fiches.flatMap(f => f.mesures.map(m => m.label)))];
  const ateliers = Object.fromEntries(DB.ateliers().map(a => [a.id, a.nom]));
  const rows = [['Atelier','Nom','Téléphone','Pièce','Coupe','Taille','Poids','Statut','Origine','Date', ...labels].join(';')];
  for (const f of fiches) {
    const map = Object.fromEntries(f.mesures.map(m => [m.label, m.valeur ?? '']));
    rows.push([ateliers[f.atelierId] || '', f.nom, f.tel, f.piece, f.coupe, f.taille, f.poids ?? '', f.statut,
      f.origine || 'atelier', new Date(f.date).toLocaleDateString('fr-FR'),
      ...labels.map(l => map[l] ?? '')].map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'));
  }
  download(new Blob(['\ufeff' + rows.join('\n')], { type: 'text/csv' }), filename);
}
function ficheCard(f, showAtelier = false) {
  const atelier = showAtelier ? DB.atelierById(f.atelierId) : null;
  return `<div class="card" data-id="${f.id}">
    <h3>${escapeHtml(f.nom)}</h3>
    <div class="meta">${escapeHtml(f.piece)} · coupe ${escapeHtml(f.coupe)}<br>
    Taille ${f.taille} cm${f.poids ? ' · ' + f.poids + ' kg' : ''}<br>
    ${new Date(f.date).toLocaleDateString('fr-FR')} · ${f.mesures.filter(m => m.valeur).length} mesures
    ${f.origine === 'cliente' ? ' · reçue via le lien cliente' : ''}
    ${atelier ? '<br>' + escapeHtml(atelier.nom) : ''}</div>
    <span class="badge ${f.statut}">${statutLabel(f.statut)}</span>
    ${f.dateLivraison ? `<div class="meta livraison">Livraison prévue : ${new Date(f.dateLivraison + 'T12:00').toLocaleDateString('fr-FR')}</div>` : ''}
  </div>`;
}
function bindCards(container) {
  container.querySelectorAll('.card').forEach(c => c.addEventListener('click', () => showDetail(c.dataset.id)));
}

// ---------- Dashboard atelier ----------
function currentAtelier() { const s = Session.get(); return s?.role === 'atelier' ? DB.atelierById(s.atelierId) : null }
function usageMois(atelier) { return DB.fichesAtelier(atelier.id).filter(thisMonth).length }
function planAtteint(atelier) { return usageMois(atelier) >= PLANS[atelier.plan].limiteMois }

function renderDashboard() {
  const a = currentAtelier(); if (!a) return;
  const fiches = DB.fichesAtelier(a.id);
  $('dash-title').textContent = a.nom;
  $('stat-total').textContent = fiches.length;
  $('stat-validees').textContent = fiches.filter(f => f.statut !== 'a-valider').length;
  $('stat-attente').textContent = fiches.filter(f => f.statut === 'a-valider').length;
  $('stat-mois').textContent = fiches.filter(thisMonth).length;
  const plan = PLANS[a.plan], usage = usageMois(a);
  $('plan-nom').textContent = plan.nom + (plan.prix ? ` — ${plan.prix} €/mois` : ' — gratuit');
  $('plan-usage').textContent = plan.limiteMois === Infinity
    ? `${usage} fiche(s) ce mois-ci · illimité`
    : `${usage} / ${plan.limiteMois} fiches ce mois-ci`;
  const fill = $('usage-fill');
  fill.style.width = plan.limiteMois === Infinity ? '100%' : Math.min(100, usage / plan.limiteMois * 100) + '%';
  fill.classList.toggle('full', planAtteint(a));
  $('plan-limit-msg').classList.toggle('hidden', !planAtteint(a));
  const link = location.origin + location.pathname + '?atelier=' + encodeURIComponent(a.slug) + '&nom=' + encodeURIComponent(a.nom);
  $('share-link').value = link;
  $('btn-share-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(
    `Bonjour, pour préparer votre pièce, prenez vos mesures en 2 minutes avec ce lien : ${link}\nVos photos ne sont stockées nulle part : elles servent uniquement au calcul, sur votre téléphone, et sont effacées dès la mesure terminée.`);
  const q = $('search').value.toLowerCase(), st = $('filter-statut').value;
  const list = fiches.filter(f => (!q || (f.nom + ' ' + f.piece + ' ' + (f.tel || '')).toLowerCase().includes(q)) && (!st || f.statut === st));
  const tri = $('sort-fiches')?.value || 'date-desc';
  list.sort((x, y) => tri === 'nom' ? x.nom.localeCompare(y.nom, 'fr')
    : tri === 'date-asc' ? new Date(x.date) - new Date(y.date)
    : tri === 'livraison' ? (x.dateLivraison || '9999').localeCompare(y.dateLivraison || '9999')
    : new Date(y.date) - new Date(x.date));
  $('empty-state').style.display = list.length ? 'none' : 'block';
  $('empty-state').textContent = fiches.length
    ? 'Aucune fiche ne correspond à la recherche ou au filtre.'
    : 'Aucune fiche pour l\'instant. Cliquez sur « + Nouvelle mesure », ou envoyez votre lien de prise de mesure à une cliente.';
  $('liste-fiches').innerHTML = list.map(f => ficheCard(f)).join('');
  bindCards($('liste-fiches'));
}
$('search').addEventListener('input', renderDashboard);
$('filter-statut').addEventListener('change', renderDashboard);
$('sort-fiches')?.addEventListener('change', renderDashboard);
$('btn-export-csv').addEventListener('click', () => { const a = currentAtelier(); if (a) exportCsv(DB.fichesAtelier(a.id), 'ateliermesures-mes-fiches.csv') });
$('btn-copy-link').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('share-link').value); $('copy-feedback').textContent = 'Lien copié.'; toast('Lien cliente copié.'); }
  catch { $('share-link').select(); document.execCommand('copy'); $('copy-feedback').textContent = 'Lien copié.'; toast('Lien cliente copié.'); }
});

// ---------- Paramètres atelier ----------
function renderSettings() {
  const a = currentAtelier(); if (!a) return;
  $('set-nom').value = a.nom;
  $('set-specialite').value = a.specialite;
  $('set-aisance').value = a.settings?.aisanceDefaut || 'normal';
  const sel = a.settings?.mesures || MESURES_DISPONIBLES;
  $('set-mesures').innerHTML = MESURES_DISPONIBLES.map(m =>
    `<label><input type="checkbox" value="${escapeHtml(m)}" ${sel.includes(m) ? 'checked' : ''}> ${escapeHtml(m)}</label>`).join('');
  $('settings-feedback').textContent = '';
}
$('btn-save-settings').addEventListener('click', async () => {
  const a = currentAtelier(); if (!a) return;
  const mesures = [...document.querySelectorAll('#set-mesures input:checked')].map(i => i.value);
  if (!mesures.length) return toast('Gardez au moins une mesure.', 'error');
  if (BACKEND.on) {
    try {
      const r = await apiCall('atelier.php?action=settings', { method: 'POST', body: {
        nom: $('set-nom').value.trim(), specialite: $('set-specialite').value,
        settings: { aisanceDefaut: $('set-aisance').value, mesures } } });
      cacheRemoteUser(r.user); renderNav();
      $('settings-feedback').textContent = 'Paramètres enregistrés.'; toast('Paramètres enregistrés.');
    } catch (e) { toast(e.message, 'error'); }
    return;
  }
  const all = DB.ateliers(); const x = all.find(y => y.id === a.id);
  x.nom = $('set-nom').value.trim() || x.nom;
  x.specialite = $('set-specialite').value;
  x.settings = { aisanceDefaut: $('set-aisance').value, mesures };
  DB.saveAteliers(all); renderNav();
  $('settings-feedback').textContent = 'Paramètres enregistrés.'; toast('Paramètres enregistrés.');
});

// ---------- Admin ----------
function renderAdmin() {
  const ateliers = DB.ateliers(), fiches = DB.fiches();
  $('adm-ateliers').textContent = ateliers.length;
  $('adm-fiches').textContent = fiches.length;
  $('adm-mois').textContent = fiches.filter(thisMonth).length;
  $('adm-validation').textContent = fiches.length ? Math.round(fiches.filter(f => f.statut !== 'a-valider').length / fiches.length * 100) + '%' : '—';
  $('adm-revenu').textContent = ateliers.filter(a => a.statut === 'actif').reduce((s, a) => s + PLANS[a.plan].prix, 0) + ' €';
  // Graphique 6 mois
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
    months.push({ label: d.toLocaleDateString('fr-FR', { month: 'short' }),
      count: fiches.filter(f => { const x = new Date(f.date); return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear() }).length });
  }
  const max = Math.max(1, ...months.map(m => m.count));
  $('adm-chart').innerHTML = months.map(m => `<div class="chart-col">
    <div class="chart-val">${m.count}</div>
    <div class="chart-bar" style="height:${Math.max(3, m.count / max * 110)}px"></div>
    <div class="chart-label">${escapeHtml(m.label)}</div></div>`).join('');
  // Tableau ateliers
  document.querySelector('#adm-table-ateliers tbody').innerHTML = ateliers.map(a => `<tr>
    <td><strong>${escapeHtml(a.nom)}</strong><br><span class="hint">/${escapeHtml(a.slug)}</span></td>
    <td>${escapeHtml(a.email)}</td>
    <td><span class="badge plan">${PLANS[a.plan].nom}${PLANS[a.plan].prix ? ' · ' + PLANS[a.plan].prix + ' €' : ''}</span></td>
    <td>${DB.fichesAtelier(a.id).length}</td>
    <td>${new Date(a.createdAt).toLocaleDateString('fr-FR')}</td>
    <td><span class="badge ${a.statut}">${a.statut === 'actif' ? 'Actif' : 'Suspendu'}</span></td>
    <td><button class="btn ghost" data-toggle-atelier="${a.id}">${a.statut === 'actif' ? 'Suspendre' : 'Réactiver'}</button></td>
  </tr>`).join('') || '<tr><td colspan="7" class="hint">Aucun atelier pour l\'instant. Lancez la démo depuis l\'écran de connexion.</td></tr>';
  document.querySelectorAll('[data-toggle-atelier]').forEach(b => b.addEventListener('click', async () => {
    const all = DB.ateliers(); const x = all.find(y => String(y.id) === String(b.dataset.toggleAtelier));
    const nouveau = x.statut === 'actif' ? 'suspendu' : 'actif';
    if (BACKEND.on) {
      try { await apiCall('admin.php?action=atelier', { method: 'POST', body: { id: +x.id, statut: nouveau } }); await refreshRemoteCache(); }
      catch (e) { return toast(e.message, 'error'); }
    } else { x.statut = nouveau; DB.saveAteliers(all); }
    renderAdmin();
  }));
  const sel = $('adm-filter-atelier'), cur = sel.value;
  sel.innerHTML = '<option value="">Tous les ateliers</option>' + ateliers.map(a => `<option value="${a.id}">${escapeHtml(a.nom)}</option>`).join('');
  sel.value = cur;
  renderAdminFiches();
}
function renderAdminFiches() {
  const q = $('adm-search').value.toLowerCase(), at = $('adm-filter-atelier').value, st = $('adm-filter-statut').value;
  const list = DB.fiches().filter(f => (!q || (f.nom + ' ' + f.piece + ' ' + (f.tel || '')).toLowerCase().includes(q))
    && (!at || f.atelierId === at) && (!st || f.statut === st));
  $('adm-liste-fiches').innerHTML = list.map(f => ficheCard(f, true)).join('');
  $('adm-empty').classList.toggle('hidden', list.length > 0);
  bindCards($('adm-liste-fiches'));
}
$('adm-search').addEventListener('input', renderAdminFiches);
$('adm-filter-atelier').addEventListener('change', renderAdminFiches);
$('adm-filter-statut').addEventListener('change', renderAdminFiches);
$('btn-adm-export').addEventListener('click', () => exportCsv(DB.fiches(), 'ateliermesures-toutes-fiches.csv'));

// ---------- Détail fiche ----------
let detailReturn = 'dashboard';
function showDetail(id) {
  const f = DB.fiches().find(x => x.id === id); if (!f) return;
  detailReturn = currentView === 'admin' ? 'admin' : 'dashboard';
  const atelier = DB.atelierById(f.atelierId);
  $('detail-content').innerHTML = `
    <h2>${escapeHtml(f.nom)} <span class="badge ${f.statut}">${statutLabel(f.statut)}</span>
    ${f.dateLivraison ? `<div class="meta livraison">Livraison prévue : ${new Date(f.dateLivraison + 'T12:00').toLocaleDateString('fr-FR')}</div>` : ''}</h2>
    <div class="detail-grid">
      <div><strong>Atelier :</strong> ${escapeHtml(atelier?.nom || '—')}</div>
      <div><strong>Origine :</strong> ${f.origine === 'cliente' ? 'Lien cliente' : 'Saisie atelier'}</div>
      <div><strong>Pièce :</strong> ${escapeHtml(f.piece)}</div><div><strong>Coupe :</strong> ${escapeHtml(f.coupe)}</div>
      <div><strong>Taille :</strong> ${f.taille} cm</div><div><strong>Poids :</strong> ${f.poids ? f.poids + ' kg' : '—'}</div>
      <div><strong>Téléphone :</strong> ${escapeHtml(f.tel || '—')}</div>
      <div><strong>Date :</strong> ${new Date(f.date).toLocaleString('fr-FR')}</div>
    </div>
    <div class="detail-actions">
      <label>Statut de la commande
        <select id="d-statut">${Object.entries(STATUTS).map(([k, v]) => `<option value="${k}" ${f.statut === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Date de livraison prévue<input id="d-livraison" type="date" value="${f.dateLivraison || ''}"></label>
    </div>
    <label>Notes de l'atelier<textarea id="d-notes" rows="3" placeholder="Tissu, essayages, remarques…">${escapeHtml(f.notes || '')}</textarea></label>
    <div class="row"><button class="btn primary" id="d-save-meta">Enregistrer statut, livraison et notes</button></div>
    ${f.historique?.length ? `<p class="hint"><strong>Historique :</strong><br>${f.historique.map(h => escapeHtml(new Date(h.date).toLocaleString('fr-FR') + ' — ' + h.texte)).join('<br>')}</p>` : ''}
    <p class="hint">Aucune photo n'est attachée à cette fiche : seules les mesures ci-dessous ont été conservées.</p>
    <table><thead><tr><th>Mesure</th><th>Valeur (cm)</th><th>Confiance</th><th>Source</th></tr></thead>
    <tbody>${f.mesures.map(m => `<tr><td>${escapeHtml(m.label)}</td><td><strong>${m.valeur ?? '—'}</strong></td>
      <td><span class="conf ${m.confiance}">${m.confiance}</span></td><td>${escapeHtml(m.source)}</td></tr>`).join('')}</tbody></table>
    <div class="row">
      ${f.statut === 'a-valider' ? '<button class="btn primary" id="d-validate">Valider la fiche</button>' : ''}
      <button class="btn" id="d-print">Imprimer / PDF</button>
      <button class="btn" id="d-json">Exporter JSON</button>
      <button class="btn" id="d-csv">Exporter CSV</button>
      <button class="btn ghost" id="d-delete">Supprimer</button>
    </div>`;
  showView('detail');
  $('d-print').addEventListener('click', () => window.print());
  $('d-json').addEventListener('click', () => download(new Blob([JSON.stringify(f, null, 2)], { type: 'application/json' }), `fiche-${f.nom.replace(/\s+/g, '-')}.json`));
  $('d-csv').addEventListener('click', () => exportCsv([f], `fiche-${f.nom.replace(/\s+/g, '-')}.csv`));
  $('d-delete').addEventListener('click', async () => {
    if (await confirmModal('Supprimer cette fiche ?', `La fiche de ${f.nom} et ses mesures seront définitivement supprimées.`)) {
      if (BACKEND.on) { try { await apiCall('fiches.php?action=delete', { method: 'POST', body: { id: +id } }); await refreshRemoteCache(); } catch (e) { return toast(e.message, 'error'); } }
      else DB.deleteFiche(id);
      toast('Fiche supprimée.'); showView(detailReturn);
    }
  });
  const pushHist = texte => [...(f.historique || []), { date: new Date().toISOString(), texte }];
  $('d-save-meta').addEventListener('click', async () => {
    const patch = { statut: $('d-statut').value, dateLivraison: $('d-livraison').value || null, notes: $('d-notes').value.trim() };
    if (BACKEND.on) {
      try { await apiCall('fiches.php?action=update', { method: 'POST', body: { id: +id, ...patch } }); await refreshRemoteCache(); }
      catch (e) { return toast(e.message, 'error'); }
    } else {
      if (patch.statut !== f.statut) patch.historique = pushHist('Statut : ' + statutLabel(f.statut) + ' → ' + statutLabel(patch.statut));
      DB.updateFiche(id, patch);
    }
    toast('Fiche mise à jour.'); showDetail(id);
  });
  const v = $('d-validate'); if (v) v.addEventListener('click', async () => {
    if (BACKEND.on) {
      try { await apiCall('fiches.php?action=update', { method: 'POST', body: { id: +id, statut: 'validee' } }); await refreshRemoteCache(); }
      catch (e) { return toast(e.message, 'error'); }
    } else DB.updateFiche(id, { statut: 'validee', historique: pushHist('Fiche validée') });
    toast('Fiche validée.'); showDetail(id);
  });
}
$('btn-back-dashboard').addEventListener('click', () => showView(detailReturn));

// ---------- Flux prise de mesures (atelier ou cliente) ----------
const state = { face: null, profil: null, mesures: null };
let flowMode = 'atelier'; // 'atelier' | 'public' | 'test' (test : rien n'est enregistré, aucun envoi)

// Libère définitivement les images en mémoire et leurs aperçus DOM.
// Appelée à l'enregistrement, à l'envoi et à l'abandon du flux.
function clearPhotos() {
  for (const side of ['face', 'profil']) {
    if (state[side]?.img) { state[side].img.src = ''; }
    state[side] = null;
    const thumb = $('thumb-' + side);
    if (thumb) { thumb.removeAttribute('src'); thumb.classList.add('hidden'); }
    const st = $('thumb-' + side + '-status');
    if (st) st.textContent = '— en attente';
  }
  $('btn-analyser').disabled = true;
}

function startFlow(mode) {
  flowMode = mode;
  const pub = mode === 'public';
  const test = mode === 'test';
  if (mode === 'atelier') {
    const a = currentAtelier();
    if (a && planAtteint(a)) {
      alert(`Limite du plan ${PLANS[a.plan].nom} atteinte (${PLANS[a.plan].limiteMois} fiches ce mois-ci). Passez à un plan supérieur pour continuer.`);
      showView('dashboard'); return;
    }
    if (a) $('f-coupe').value = a.settings?.aisanceDefaut || 'normal';
  }
  $('flow-title').textContent = test ? 'Test de mesure — sans compte, rien n\'est enregistré' : pub ? 'Vos mesures' : 'Nouvelle prise de mesures';
  $('label-nom').textContent = test ? 'Votre prénom (optionnel)' : pub ? 'Votre prénom *' : 'Nom de la cliente *';
  $('f-nom').placeholder = pub ? 'Ex. Sara' : 'Ex. Sara Benali';
  $('wrap-tel').classList.toggle('hidden', pub || test);
  $('wrap-coupe').classList.toggle('hidden', pub || test);
  $('wrap-notes').classList.toggle('hidden', pub || test);
  $('res-actions-atelier').classList.toggle('hidden', pub || test);
  $('res-actions-public').classList.toggle('hidden', !pub);
  $('res-actions-test').classList.toggle('hidden', !test);
  $('res-test-note').classList.toggle('hidden', !test);
  $('diagnostic-box')?.classList.toggle('hidden', !(test || pub));
  $('btn-manuel').classList.toggle('hidden', pub);
  document.querySelectorAll('#table-mesures .col-tech').forEach(c => c.classList.toggle('hidden', pub));
  $('res-hint').innerHTML = test
    ? 'Voici vos mesures de test, avec leur niveau de confiance. Comparez-les à votre mètre ruban.'
    : pub
    ? 'Voici vos mesures. Vous pouvez corriger une valeur si vous la connaissez déjà. L\'atelier les vérifiera avant de couper le tissu.'
    : 'Valeurs calculées depuis les photos, modifiables. Vérifiez les mesures critiques avant découpe. Confiance : <span class="conf haute">haute</span> <span class="conf moyenne">moyenne</span> <span class="conf basse">à confirmer</span>';
  $('panel-envoi').classList.add('hidden');
  clearPhotos(); state.mesures = null;
  // Chaque parcours repart de l'écran de préparation guidée.
  $('prep-panel')?.classList.remove('hidden');
  $('capture-live')?.classList.add('hidden');
  setStep(1);
  showView('nouvelle');
}
function setStep(n) {
  [1, 2, 3].forEach(i => $('step' + i).classList.toggle('on', i === n));
  $('panel-cliente').classList.toggle('hidden', n !== 1);
  $('panel-photos').classList.toggle('hidden', n !== 2);
  $('panel-resultats').classList.toggle('hidden', n !== 3);
  if (n !== 2 && typeof stopCamera === 'function' && live.stream) stopCamera();
}
$('btn-to-photos').addEventListener('click', () => {
  if (flowMode !== 'test' && !$('f-nom').value.trim()) { markInvalid('f-nom'); return toast(flowMode === 'public' ? 'Indiquez votre prénom.' : 'Indiquez le nom de la cliente.', 'error'); }
  const t = +$('f-taille').value;
  if (!t || t < 100 || t > 220) { markInvalid('f-taille'); return toast('Indiquez une taille plausible en cm (100–220). Elle sert d\'échelle pour tous les calculs.', 'error'); }
  const poids = $('f-poids').value;
  if (poids && (+poids < 25 || +poids > 250)) { markInvalid('f-poids'); return toast('Poids implausible (25–250 kg), ou laissez le champ vide.', 'error'); }
  // Test réel du 2026-12-14 : sans poids, aucun contrôle statistique ne peut
  // rattraper une silhouette mal lue (taille −13 cm, hanches absurdes).
  // On insiste une fois, sans bloquer définitivement.
  if (flowMode === 'test' && !poids && !$('f-poids').dataset.warned) {
    $('f-poids').dataset.warned = '1'; markInvalid('f-poids');
    return toast('Ajoutez votre poids si possible : il fiabilise fortement les tours. Touchez à nouveau Continuer pour passer sans.', 'error');
  }
  const tel = $('f-tel').value.trim();
  if (flowMode === 'atelier' && tel && !/^[+0-9][0-9 .()-]{7,}$/.test(tel)) { markInvalid('f-tel'); return toast('Numéro de téléphone incomplet, ou laissez le champ vide.', 'error'); }
  setStep(2);
});
$('btn-back-cliente').addEventListener('click', () => setStep(1));
$('btn-back-photos').addEventListener('click', () => setStep(2));
$('btn-back-photos-public').addEventListener('click', () => setStep(2));
$('btn-public-start').addEventListener('click', () => startFlow('public'));
// Test sans compte : aucune fiche, aucun envoi API, aucun localStorage.
document.querySelectorAll('[data-start-test]').forEach(b => b.addEventListener('click', () => showView('test')));
$('btn-test-start').addEventListener('click', () => startFlow('test'));
$('btn-test-back').addEventListener('click', () => showView('landing'));
$('btn-test-again').addEventListener('click', () => { resetFlowForm(); startFlow('test'); });

function collectMesures() {
  document.querySelectorAll('#table-mesures input').forEach(inp => {
    const v = parseFloat(inp.value); state.mesures[+inp.dataset.i].valeur = isNaN(v) ? null : v;
  });
  return state.mesures;
}
function buildFiche(statut, atelierId, origine) {
  // Seuls les chiffres et métadonnées sont persistés — jamais de photo.
  return {
    id: uid('f'), atelierId, origine,
    nom: $('f-nom').value.trim(), tel: flowMode === 'public' ? '' : $('f-tel').value.trim(),
    taille: +$('f-taille').value, poids: +$('f-poids').value || null,
    piece: $('f-piece').value, coupe: $('f-coupe').value,
    notes: flowMode === 'public' ? '' : $('f-notes').value.trim(),
    statut, date: new Date().toISOString(), mesures: collectMesures()
  };
}
function resetFlowForm() {
  ['f-nom', 'f-tel', 'f-taille', 'f-poids', 'f-notes'].forEach(id => $(id).value = '');
  if ($('f-sexe')) $('f-sexe').value = '';
  delete $('f-poids').dataset.warned;
  clearPhotos(); state.mesures = null; setStep(1);
}
async function saveCurrent(statut) {
  const a = currentAtelier(); if (!a) return;
  const fiche = buildFiche(statut, a.id, 'atelier');
  if (BACKEND.on) {
    try {
      const r = await apiCall('fiches.php?action=create', { method: 'POST', body: fiche });
      await refreshRemoteCache();
      resetFlowForm();
      toast(statut === 'validee' ? 'Fiche enregistrée et validée.' : 'Fiche enregistrée, à valider.');
      showDetail(String(r.fiche.id));
    } catch (e) { toast(e.message, 'error'); }
    return;
  }
  DB.addFiche(fiche);
  resetFlowForm();
  toast(statut === 'validee' ? 'Fiche enregistrée et validée.' : 'Fiche enregistrée, à valider.');
  showDetail(fiche.id);
}
$('btn-save').addEventListener('click', () => saveCurrent('a-valider'));
$('btn-save-validate').addEventListener('click', () => saveCurrent('validee'));

$('btn-send-public').addEventListener('click', async () => {
  const atelierNom = publicNom || publicAtelier?.nom || 'votre atelier';
  const fiche = buildFiche('a-valider', publicAtelier?.id || ('externe-' + publicSlug), 'cliente');
  // Même appareil : la fiche est rattachée à l'atelier local si celui-ci existe ici.
  // Depuis le téléphone de la cliente, sans backend, elle ne peut pas remonter
  // automatiquement : le récapitulatif partageable ci-dessous fait la transmission.
  let recueServeur = false;
  if (BACKEND.on) {
    try {
      await apiCall('fiches.php?action=public', { method: 'POST', body: { ...fiche, slug: publicSlug, site_web: '' } });
      recueServeur = true;
    } catch (e) { console.warn('Envoi serveur échoué, récapitulatif en secours', e); }
  } else if (publicAtelier) DB.addFiche(fiche);
  const lignes = fiche.mesures.filter(m => m.valeur != null).map(m => `- ${m.label} : ${m.valeur} cm`).join('\n');
  const recap = `Bonjour ${atelierNom}, voici mes mesures prises avec AtelierMesures.\n\n`
    + `Prénom : ${fiche.nom}\nTaille : ${fiche.taille} cm${fiche.poids ? `\nPoids : ${fiche.poids} kg` : ''}\nPièce : ${fiche.piece}\n\n${lignes}\n\n`
    + `Mes photos n'ont pas été conservées : elles ont servi au calcul sur mon téléphone et ont été effacées. Merci de vérifier ces mesures avant découpe.`;
  $('recap-text').value = recap;
  $('btn-recap-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(recap);
  $('recap-feedback').textContent = recueServeur
    ? 'Vos mesures ont bien été reçues par l\'atelier. Le récapitulatif ci-dessous est une copie pour vous.'
    : '';
  resetFlowForm();
  $('panel-resultats').classList.add('hidden');
  $('panel-envoi').classList.remove('hidden');
  [1, 2, 3].forEach(i => $('step' + i).classList.toggle('on', i === 3));
  window.scrollTo(0, 0);
});
$('btn-recap-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('recap-text').value); }
  catch { $('recap-text').select(); document.execCommand('copy'); }
  $('recap-feedback').textContent = 'Récapitulatif copié. Collez-le dans votre message à l\'atelier.';
});

// ---------- Démarrage ----------
(async function init() {
  await migrate();
  if (isPublic) {
    document.body.classList.add('public-mode');
    publicAtelier = DB.atelierBySlug(publicSlug);
    const nom = publicNom || publicAtelier?.nom || 'Votre atelier';
    $('public-atelier-nom').textContent = nom;
    document.title = 'Prendre mes mesures — ' + nom;
    showView('public');
    return;
  }
  await detectBackend();
  renderNav();
  if (isTestRoute) {
    document.title = 'Tester la mesure — AtelierMesures';
    showView('test');
    return;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  const s = Session.get();
  if (s?.role === 'admin') showView('admin');
  else if (s?.role === 'atelier' && currentAtelier()) showView('dashboard');
  else showView('landing');
})();

// ---------- Capture caméra live guidée ----------
const live={side:'face',stream:null,landmarker:null,raf:null,stableSince:0,counting:false,lastTs:0,redKey:null,redSince:0,instruction:''};
const video=$('live-video'), overlay=$('live-overlay');
const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------- Guidage vocal français (bonus : le texte reste toujours affiché) ----------
// Démarre uniquement après un geste utilisateur (bouton « Je suis prêt »),
// repli silencieux si speechSynthesis est absent.
const voice={
  enabled:(()=>{try{return localStorage.getItem('am-guidage-vocal')!=='off';}catch{return true;}})(),
  last:{},
  frVoice:null,
  pickVoice(){
    try{
      const vs=speechSynthesis.getVoices();
      this.frVoice=vs.find(v=>/^fr[-_]FR/i.test(v.lang))||vs.find(v=>/^fr/i.test(v.lang))||null;
    }catch{this.frVoice=null;}
  },
  speak(text,key=text,{force=false,rate=0.95}={}){
    if(!this.enabled||!('speechSynthesis' in window)||!text) return;
    const now=Date.now();
    // Anti-répétition : même consigne au plus une fois toutes les 6 s
    // (sauf compte à rebours / transitions, forcés).
    if(!force&&this.last[key]&&now-this.last[key]<6000) return;
    this.last[key]=now;
    try{
      if(force) speechSynthesis.cancel();
      else if(speechSynthesis.speaking||speechSynthesis.pending) return; // ne pas empiler
      const u=new SpeechSynthesisUtterance(text);
      u.lang='fr-FR'; u.rate=rate;
      if(!this.frVoice) this.pickVoice();
      if(this.frVoice) u.voice=this.frVoice;
      speechSynthesis.speak(u);
    }catch(e){console.warn('Guidage vocal indisponible',e);}
  },
  stop(){try{speechSynthesis.cancel();}catch{}}
};
if('speechSynthesis' in window){
  voice.pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged',()=>voice.pickVoice());
}
function refreshSoundButtons(){
  const on=voice.enabled;
  const b=$('btn-sound'); if(b){b.textContent=on?'🔊':'🔇';b.setAttribute('aria-pressed',String(on));}
  const p=$('btn-sound-prep'); if(p){p.textContent=on?'🔊 Guidage vocal : activé':'🔇 Guidage vocal : coupé';p.setAttribute('aria-pressed',String(on));}
}
function toggleVoice(){
  voice.enabled=!voice.enabled;
  try{localStorage.setItem('am-guidage-vocal',voice.enabled?'on':'off');}catch{}
  if(!voice.enabled) voice.stop();
  refreshSoundButtons();
  if(voice.enabled) voice.speak('Guidage vocal activé.','son-on',{force:true});
}
$('btn-sound')?.addEventListener('click',toggleVoice);
$('btn-sound-prep')?.addEventListener('click',toggleVoice);
refreshSoundButtons();

// Écran de préparation → guidage : le clic débloque l'audio (politiques
// navigateur), puis la caméra démarre.
$('btn-prep-ready')?.addEventListener('click',()=>{
  $('prep-panel').classList.add('hidden');
  $('capture-live').classList.remove('hidden');
  voice.speak('Posez le téléphone à hauteur de hanche, puis reculez de deux à trois mètres. Placez-vous de face, bras légèrement décollés.','prep',{force:true});
  setInstruction(live.side==='face'?'Placez-vous de face, bras légèrement décollés':'Tournez-vous de profil');
  startCamera();
});

function setInstruction(text,ok=false,arrow=null){
  if(live.instruction!==text){
    live.instruction=text;
    const el=$('live-instruction');
    if(el) el.textContent=text;
  }
  const el=$('live-instruction');
  if(el) el.classList.toggle('ok',ok);
  const ar=$('live-arrow');
  if(ar){
    if(arrow){ar.textContent=arrow;ar.classList.remove('hidden');}
    else ar.classList.add('hidden');
  }
}
function setProgress(okCount){
  const f=$('live-progress-fill');
  if(f) f.style.width=Math.round(okCount/5*100)+'%';
}

function setLiveSide(side,announce=false){
  live.side=side; live.stableSince=0; live.redKey=null; live.redSince=0;
  $('live-title').textContent = side==='face' ? 'Étape photo 1/2 — De face' : 'Étape photo 2/2 — De profil';
  $('tab-face').className='btn'+(side==='face'?' primary':'');
  $('tab-profil').className='btn'+(side==='profil'?' primary':'');
  $('live-status').textContent = side==='face'
    ? 'Face à la caméra, bras décollés de 20 à 30°, mains nettement loin des hanches. Capture automatique quand tout est vert.'
    : 'Tournez-vous de profil, bras légèrement en arrière du buste, main loin du ventre. Capture automatique quand tout est vert.';
  setInstruction(side==='face'?'Placez-vous de face, bras légèrement décollés':'Tournez-vous de profil, bras en arrière');
  if(announce&&live.stream){
    voice.speak(side==='face'
      ? 'Placez-vous de face, bras légèrement décollés.'
      : 'Tournez-vous de profil, bras légèrement en arrière du buste.','side-'+side,{force:true});
  }
}
$('tab-face').addEventListener('click',()=>setLiveSide('face',true));
$('tab-profil').addEventListener('click',()=>setLiveSide('profil',true));

$('btn-start-camera').addEventListener('click',startCamera);
$('btn-stop-camera').addEventListener('click',stopCamera);
async function startCamera(){
  const btn=$('btn-start-camera');
  btn.disabled=true; btn.textContent='Demande d\'accès à la caméra…';
  $('live-status').textContent='Autorisez la caméra si le navigateur le demande…';
  if(!navigator.mediaDevices?.getUserMedia){
    $('live-status').textContent='⚠ Caméra non accessible dans ce navigateur. Ouvrez le lien dans Chrome ou Safari (pas dans l\'aperçu d\'une autre app), ou choisissez une photo existante.';
    btn.disabled=false; btn.textContent='Démarrer la caméra'; return;
  }
  const attempts=[
    {video:{facingMode:'user'},audio:false},
    {video:true,audio:false}
  ];
  let lastErr=null;
  for(const constraints of attempts){
    try{
      live.stream=await Promise.race([
        navigator.mediaDevices.getUserMedia(constraints),
        new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),10000))
      ]);
      break;
    }catch(e){ lastErr=e; console.warn('getUserMedia',constraints,e); }
  }
  if(!live.stream){
    $('live-status').textContent='⚠ Caméra bloquée ('+(lastErr?.name||lastErr?.message||'erreur')+'). Vérifiez l\'autorisation caméra du navigateur pour ce site, fermez les autres apps qui utilisent la caméra, puis réessayez. Sinon, choisissez une photo existante.';
    btn.disabled=false; btn.textContent='Réessayer la caméra'; return;
  }
  video.srcObject=live.stream;
  try{ await video.play(); }catch(e){ console.warn(e); }
  // Aligner le cadre d'affichage sur le format réel de la caméra : sinon
  // object-fit:cover recadre l'image et les points de guidage ne correspondent
  // plus à ce que la personne voit.
  if(video.videoWidth&&video.videoHeight){
    const ratio=video.videoWidth/video.videoHeight, stage=document.querySelector('.stage');
    stage.style.aspectRatio=video.videoWidth+'/'+video.videoHeight;
    stage.style.width='min(100%, '+(72*ratio).toFixed(1)+'vh)';
  }
  btn.disabled=false; btn.textContent='Démarrer la caméra';
  $('live-placeholder').classList.add('hidden');
  $('btn-stop-camera').classList.remove('hidden');
  $('btn-capture-now').disabled=false;
  drawGuide(null,false);
  voice.speak(live.side==='face'
    ? 'Placez-vous de face, bras légèrement décollés.'
    : 'Tournez-vous de profil, bras légèrement en arrière du buste.','side-'+live.side);
  initLiveLandmarker();
  liveLoop();
}
function stopCamera(){
  if(live.raf) cancelAnimationFrame(live.raf);
  cancelCountdown();
  voice.stop();
  live.redKey=null; live.redSince=0;
  setProgress(0);
  live.stream?.getTracks().forEach(t=>t.stop()); live.stream=null;
  video.srcObject=null;
  // Réactiver le bouton de démarrage, sinon impossible de relancer la caméra
  // après un arrêt ou après la capture du profil.
  const btn=$('btn-start-camera'); btn.disabled=false; btn.textContent='Démarrer la caméra';
  $('live-placeholder').classList.remove('hidden');
  $('btn-stop-camera').classList.add('hidden');
  $('btn-capture-now').disabled=true;
}
async function initLiveLandmarker(){
  if(live.landmarker) return;
  $('live-status').textContent='Chargement du modèle de guidage…';
  let vision=null,base=null;
  for(const b of ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14','https://unpkg.com/@mediapipe/tasks-vision@0.10.14']){
    try{ vision=await import(b+'/vision_bundle.mjs'); base=b; break; }catch(e){ console.warn('CDN KO',b,e); }
  }
  if(!vision){ $('live-status').textContent='⚠ Modèle de guidage injoignable (connexion). Le cadre reste affiché : placez-vous dedans et capturez manuellement, ou réessayez.'; drawGuide(null,false); return; }
  try{
    const fileset=await vision.FilesetResolver.forVisionTasks(base+'/wasm');
    live.landmarker=await vision.PoseLandmarker.createFromOptions(fileset,{
      baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},
      runningMode:'VIDEO',numPoses:1});
  }catch(e){
    // Sans ce filet, un échec de téléchargement du modèle laissait l'écran
    // bloqué sur « Chargement du modèle… » sans aucune explication.
    console.warn('Modèle de guidage KO',e);
    $('live-status').textContent='⚠ Guidage automatique indisponible (modèle non chargé). Placez-vous dans le cadre en pointillés et touchez « Capturer maintenant ».';
    drawGuide(null,false); return;
  }
  setLiveSide(live.side);
}
// Contrôles qualité en temps réel. Retourne {checks, allOk, landmarks}
function evaluatePose(lm,side){
  const checks={corps:false,distance:false,posture:false,angle:false,stable:false};
  if(!lm) return {checks,allOk:false};
  const nose=lm[0],shL=lm[11],shR=lm[12],elL=lm[13],elR=lm[14],wrL=lm[15],wrR=lm[16],hipL=lm[23],hipR=lm[24],ankL=lm[27],ankR=lm[28];
  const vis=p=>(p.visibility??1)>0.5;
  const top=Math.min(nose.y,shL.y,shR.y)-0.09, bottom=Math.max(ankL.y,ankR.y);
  const heightFrac=bottom-top;
  checks.corps = vis(nose)&&vis(ankL)&&vis(ankR)&&top>0.01&&bottom<0.995;
  checks.distance = heightFrac>0.62&&heightFrac<0.94;
  const shoulderTilt=Math.abs(shL.y-shR.y);
  const shoulderWidth=Math.abs(shL.x-shR.x);
  // Seuil resserré après le test réel : 0,045 de largeur d'image laissait
  // passer des mains collées aux hanches, ensuite incluses dans la silhouette
  // du bassin. On exige des poignets nettement hors du bassin (20-30°),
  // proportionnellement au cadrage (largeur d'épaules dans l'image).
  const wristGap=Math.max(0.075,shoulderWidth*0.34);
  const elbowGap=Math.max(0.05,shoulderWidth*0.22);
  const armsAway = side==='face'
    ? Math.abs(wrL.x-hipL.x)>wristGap&&Math.abs(wrR.x-hipR.x)>wristGap
      &&Math.abs(elL.x-shL.x)>elbowGap&&Math.abs(elR.x-shR.x)>elbowGap
    : true;
  checks.posture = shoulderTilt<0.035&&armsAway;
  checks.angle = side==='face' ? shoulderWidth>0.13 : shoulderWidth<0.085;
  // Diagnostic pour le guidage (quelle correction annoncer, dans quel sens).
  const diag={heightFrac,shoulderWidth,shoulderTilt,armsAway,
    centerX:(shL.x+shR.x+hipL.x+hipR.x)/4, top, bottom};
  return {checks,allOk:checks.corps&&checks.distance&&checks.posture&&checks.angle,lm,diag};
}
// Consigne du moment, par priorité : corps entier > distance > angle >
// posture > stabilité. Retourne {key, text (écran), voice, arrow}.
function guidanceFor(checks,diag,side,lm){
  if(!lm) return {key:'absent',text:'Placez-vous dans le cadre',voice:'Placez-vous dans le cadre, face au téléphone.',arrow:null};
  if(!checks.corps) return {key:'corps',text:'Reculez : on doit voir tout le corps',voice:'Reculez un peu, on doit voir tout votre corps, de la tête aux pieds.',arrow:'⬇'};
  if(!checks.distance){
    return diag.heightFrac>=0.94
      ? {key:'trop-pres',text:'Trop près : reculez un peu',voice:'Vous êtes trop près. Reculez un peu.',arrow:'⬇'}
      : {key:'trop-loin',text:'Trop loin : avancez un peu',voice:'Vous êtes trop loin. Avancez un peu.',arrow:'⬆'};
  }
  // Recentrage horizontal (aperçu miroir : l'écran inverse la gauche/droite).
  const screenX=1-diag.centerX;
  if(Math.abs(screenX-0.5)>0.16) return {key:'centre',text:'Recentrez-vous dans le cadre',voice:'Recentrez-vous dans le cadre.',arrow:screenX>0.5?'⬅':'➡'};
  if(!checks.angle){
    return side==='face'
      ? {key:'angle-face',text:'Mettez-vous de face',voice:'Mettez-vous bien de face, face au téléphone.',arrow:'↻'}
      : {key:'angle-profil',text:'Tournez-vous de profil',voice:'Tournez-vous de profil, un quart de tour.',arrow:'↻'};
  }
  if(!checks.posture){
    if(!diag.armsAway&&side==='face') return {key:'bras',text:'Écartez les bras, mains loin des hanches',voice:'Écartez les bras, mains nettement loin des hanches.',arrow:'↔'};
    return {key:'droit',text:'Tenez-vous bien droit',voice:'Tenez-vous bien droit, épaules à la même hauteur.',arrow:null};
  }
  if(!checks.stable) return {key:'stable',text:'Parfait, ne bougez plus…',voice:'Parfait, ne bougez plus.',arrow:null};
  return {key:'ok',text:'Ne bougez plus, photo…',voice:null,arrow:null};
}
function drawGuide(lm,allOk){
  const w=overlay.width=video.videoWidth||720, h=overlay.height=video.videoHeight||960;
  const ctx=overlay.getContext('2d'); ctx.clearRect(0,0,w,h);
  // Cadre silhouette cible
  ctx.strokeStyle=allOk?'#2ecc71':'rgba(255,210,63,.9)'; ctx.lineWidth=Math.max(3,w*0.006);
  ctx.setLineDash([18,12]);
  ctx.lineDashOffset=reducedMotion?0:-(performance.now()/28)%30;
  const cx=w/2, top=h*0.04, bottom=h*0.97;
  // Silhouette cible différente selon l'étape : large de face, fine de profil.
  const halfW=live.side==='profil'?w*0.16:w*0.30;
  ctx.beginPath();
  ctx.ellipse(cx,top+h*0.055,w*0.085,h*0.055,0,0,7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx-halfW*0.55,top+h*0.13);
  ctx.quadraticCurveTo(cx-halfW,top+h*0.30,cx-halfW*0.72,top+h*0.52);
  ctx.quadraticCurveTo(cx-halfW*0.85,top+h*0.72,cx-halfW*0.55,bottom);
  ctx.lineTo(cx-halfW*0.12,bottom);
  ctx.lineTo(cx,top+h*0.60);
  ctx.lineTo(cx+halfW*0.12,bottom);
  ctx.lineTo(cx+halfW*0.55,bottom);
  ctx.quadraticCurveTo(cx+halfW*0.85,top+h*0.72,cx+halfW*0.72,top+h*0.52);
  ctx.quadraticCurveTo(cx+halfW,top+h*0.30,cx+halfW*0.55,top+h*0.13);
  ctx.stroke(); ctx.setLineDash([]);
  if(lm){ ctx.fillStyle=allOk?'#2ecc71':'#ffd23f';
    for(const p of lm){ctx.beginPath();ctx.arc(p.x*w,p.y*h,Math.max(3,w*0.007),0,7);ctx.fill();} }
}
function liveLoop(){
  if(!live.stream) return;
  const now=performance.now();
  if(!live.landmarker&&video.readyState>=2&&now-live.lastTs>500){ live.lastTs=now; drawGuide(null,false); }
  if(live.landmarker&&video.readyState>=2&&now-live.lastTs>90){
    live.lastTs=now;
    let lm=null;
    try{ lm=live.landmarker.detectForVideo(video,now).landmarks?.[0]||null; }catch(e){}
    const {checks,allOk,diag}=evaluatePose(lm,live.side);
    if(allOk){ if(!live.stableSince) live.stableSince=now; }
    else live.stableSince=0;
    checks.stable = live.stableSince && (now-live.stableSince>600);
    for(const [k,v] of Object.entries(checks)){
      const li=document.querySelector(`[data-check="${k}"]`);
      li.className=v?'ok':(lm?'ko':'');
    }
    setProgress(Object.values(checks).filter(Boolean).length);
    // Consigne géante + correction vocale si le même voyant reste rouge >3 s.
    if(!live.counting){
      const g=guidanceFor(checks,diag,live.side,lm);
      setInstruction(g.text,g.key==='ok'||g.key==='stable',g.arrow);
      if(g.key==='ok'||g.key==='stable'){ live.redKey=null; live.redSince=0; }
      else{
        if(live.redKey!==g.key){ live.redKey=g.key; live.redSince=now; }
        else if(now-live.redSince>3000&&g.voice) voice.speak(g.voice,'corr-'+g.key);
      }
    }
    drawGuide(lm,allOk&&checks.stable);
    if(checks.stable&&!live.counting) startCountdown();
    if(!allOk&&live.counting) cancelCountdown();
  }
  live.raf=requestAnimationFrame(liveLoop);
}
function setRing(frac){ // anneau autour du bouton de capture
  const r=$('countdown-ring-fill');
  if(r) r.style.strokeDashoffset=String(119.4*(1-Math.max(0,Math.min(1,frac))));
}
function startCountdown(){
  live.counting=true;
  const el=$('live-countdown'); el.classList.remove('hidden');
  setInstruction('Ne bougez plus, photo…',true,null);
  let n=3; el.textContent=n; setRing(1/3);
  voice.speak('3','count',{force:true,rate:1.05});
  live.countTimer=setInterval(()=>{
    n--;
    if(n<=0){ clearInterval(live.countTimer); el.classList.add('hidden'); live.counting=false; setRing(1); capturePhoto(); }
    else{ el.textContent=n; setRing((4-n)/3); voice.speak(String(n),'count',{force:true,rate:1.05}); }
  },700);
}
function cancelCountdown(){
  clearInterval(live.countTimer); live.counting=false;
  $('live-countdown').classList.add('hidden');
  setRing(0);
}
$('btn-capture-now').addEventListener('click',()=>{cancelCountdown();capturePhoto();});
async function capturePhoto(){
  if(!video.videoWidth||!video.videoHeight){
    $('live-status').textContent='⚠ La caméra n\'envoie pas encore d\'image. Attendez une seconde et réessayez.';
    return;
  }
  const c=document.createElement('canvas');
  c.width=video.videoWidth; c.height=video.videoHeight;
  const ctx=c.getContext('2d');
  // Même orientation que l'aperçu miroir affiché à l'écran.
  ctx.translate(c.width,0); ctx.scale(-1,1);
  ctx.drawImage(video,0,0);
  const img=new Image();
  await new Promise(r=>{img.onload=r;img.src=c.toDataURL('image/jpeg',0.92);});
  // Retour immédiat : flash visuel + vibration si le téléphone le permet.
  const flash=$('live-flash');
  if(flash&&!reducedMotion){ flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
  try{navigator.vibrate?.(80);}catch{}
  await registerPhoto(live.side,img);
  if(live.side==='face'){
    setLiveSide('profil');
    voice.speak('Photo prise. Tournez-vous de profil, bras légèrement en arrière du buste.','transition-profil',{force:true});
  }
  else {
    stopCamera();
    $('live-status').textContent='✓ Deux photos capturées. Vous pouvez calculer les mesures.';
    setInstruction('Mesures terminées ✓',true,null);
    voice.speak('Mesures terminées. Vous pouvez calculer vos mesures.','fin',{force:true});
  }
}
$('input-upload').addEventListener('change',async e=>{
  const file=e.target.files[0]; if(!file) return;
  const img=await loadImage(file);
  await registerPhoto(live.side,img);
  if(live.side==='face'){
    setLiveSide('profil');
    voice.speak('Photo reçue. Choisissez maintenant la photo de profil.','transition-profil');
  }
});
async function registerPhoto(side,img){
  state[side]={img};
  const thumb=$('thumb-'+side); thumb.src=img.src; thumb.classList.remove('hidden');
  $('thumb-'+side+'-status').textContent='— analyse…';
  try{
    const res=await analyzePhoto(img);
    state[side].landmarks=res.landmarks; state[side].mask=res.mask;
    $('thumb-'+side+'-status').textContent=res.landmarks?'— ✓ corps détecté':'— ⚠ corps non détecté, reprenez la photo';
  }catch(err){
    console.error(err);
    $('thumb-'+side+'-status').textContent='— ⚠ analyse impossible (connexion ?)';
  }
  $('btn-analyser').disabled=!(state.face?.landmarks&&state.profil?.landmarks);
}
function loadImage(file){return new Promise((res,rej)=>{const img=new Image();img.onload=()=>res(img);img.onerror=rej;img.src=URL.createObjectURL(file)})}

// ---------- MediaPipe (chargé à la demande depuis le CDN officiel) ----------
let poseLandmarker=null, segmenter=null;
async function initModels(){
  if(poseLandmarker) return;
  $('analyse-status').textContent='Chargement du modèle de détection (une seule fois)…';
  let vision=null,base=null;
  for(const b of ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14','https://unpkg.com/@mediapipe/tasks-vision@0.10.14']){
    try{ vision=await import(b+'/vision_bundle.mjs'); base=b; break; }catch(e){ console.warn('CDN KO',b,e); }
  }
  if(!vision) throw new Error('Modèle de détection injoignable');
  const fileset=await vision.FilesetResolver.forVisionTasks(base+'/wasm');
  poseLandmarker=await vision.PoseLandmarker.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'},
    runningMode:'IMAGE',numPoses:1});
  try{
    segmenter=await vision.ImageSegmenter.createFromOptions(fileset,{
      baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite'},
      runningMode:'IMAGE',outputCategoryMask:true,outputConfidenceMasks:false});
  }catch(e){ console.warn('Segmentation indisponible, repli sur les points seuls',e); }
  $('analyse-status').textContent='';
}
async function analyzePhoto(img){
  await initModels();
  const pose=poseLandmarker.detect(img);
  const landmarks=pose.landmarks?.[0]||null;
  let mask=null;
  if(segmenter&&landmarks){
    const seg=segmenter.segment(img);
    if(seg.categoryMask){ mask={data:seg.categoryMask.getAsUint8Array(),width:seg.categoryMask.width,height:seg.categoryMask.height}; }
  }
  return {landmarks,mask};
}

// ---------- Calcul des mesures (niveaux 1 + 2) ----------
// Repères MediaPipe : 0 nez, 11/12 épaules, 13/14 coudes, 15/16 poignets, 23/24 hanches, 25/26 genoux, 27/28 chevilles.
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const ellipseCirc=(w,d)=>{ // circonférence approchée (Ramanujan), w=largeur, d=profondeur
  const a=w/2,b=d/2; return Math.PI*(3*(a+b)-Math.sqrt((3*a+b)*(a+3*b)));
};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const median=arr=>{const a=[...arr].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:null;};
// Segment continu de silhouette contenant (ou le plus proche de) le centre du
// torse, sur une ligne du masque. Un min/max global inclurait les bras.
function silhouetteRun(mask,yFrac,centerXFrac=0.5){
  if(!mask) return null;
  const y=Math.min(mask.height-1,Math.max(0,Math.round(yFrac*mask.height)));
  const cx=Math.min(mask.width-1,Math.max(0,Math.round(centerXFrac*mask.width)));
  const runs=[]; let start=null;
  for(let x=0;x<=mask.width;x++){
    const on=x<mask.width&&mask.data[y*mask.width+x]>0;
    if(on&&start===null) start=x;
    if(!on&&start!==null){ runs.push([start,x-1]); start=null; }
  }
  if(!runs.length) return null;
  const containing=runs.find(([a,b])=>cx>=a&&cx<=b);
  const run=containing||runs.reduce((best,r)=>{
    const d=Math.min(Math.abs(cx-r[0]),Math.abs(cx-r[1]));
    const bd=Math.min(Math.abs(cx-best[0]),Math.abs(cx-best[1]));
    return d<bd?r:best;
  });
  return {left:run[0]/mask.width,right:(run[1]+1)/mask.width,
          widthFrac:(run[1]-run[0]+1)/mask.width,containsCenter:!!containing};
}
// Largeur de silhouette bornée par l'anatomie (landmarks) et échantillonnée
// sur plusieurs lignes (médiane) : au niveau des hanches, les mains/avant-bras
// fusionnent souvent avec le bassin dans le masque du segmenter « selfie »
// (pensé pour les portraits) — test réel du 2026-12-14 : hanches à 132,7 cm.
// Les bornes gauche/droite coupent ce qui dépasse du torse plausible.
function boundedSilhouetteWidth(mask,yFrac,centerXFrac,leftBound=0,rightBound=1){
  if(!mask) return null;
  const widths=[],rawWidths=[]; let last=null;
  for(const dy of [-0.012,-0.006,0,0.006,0.012]){
    const run=silhouetteRun(mask,yFrac+dy,centerXFrac);
    if(!run) continue;
    // Un segment qui ne contient pas le centre et en est loin = un bras ou
    // une cuisse isolée, pas le torse : on l'ignore.
    if(!run.containsCenter&&Math.min(Math.abs(centerXFrac-run.left),Math.abs(centerXFrac-run.right))>0.035) continue;
    const left=Math.max(run.left,leftBound), right=Math.min(run.right,rightBound);
    if(right-left<0.02) continue;
    widths.push(right-left); rawWidths.push(run.widthFrac);
    last={left,right,rawLeft:run.left,rawRight:run.right};
  }
  if(!widths.length) return null;
  const widthFrac=median(widths), rawWidthFrac=median(rawWidths);
  return {widthFrac,rawWidthFrac,left:last.left,right:last.right,
          rawLeft:last.rawLeft,rawRight:last.rawRight,
          trimmed:rawWidthFrac-widthFrac>0.008};
}
function silhouetteWidth(mask,yFrac,centerXFrac=0.5){
  const r=boundedSilhouetteWidth(mask,yFrac,centerXFrac);
  return r?r.widthFrac:null;
}
// Modèle statistique de secours/contrôle (niveau 2) : ratios de circonférence
// rapportés à la stature, base à IMC 22, pente par point d'IMC. Valeurs
// anthropométriques moyennes larges (pas une mesure) : elles servent à
// détecter une silhouette aberrante et à la remplacer, en confiance basse.
function statisticalCircumferences(tailleCm,poids,sexe){
  const s=sexe==='homme'?'homme':sexe==='femme'?'femme':'inconnu';
  const base={femme:{poitrine:.545,taille:.440,hanches:.575},
              homme:{poitrine:.520,taille:.475,hanches:.565},
              inconnu:{poitrine:.530,taille:.455,hanches:.570}}[s];
  const slope={femme:{poitrine:.0085,taille:.0100,hanches:.0080},
               homme:{poitrine:.0070,taille:.0100,hanches:.0075},
               inconnu:{poitrine:.0078,taille:.0100,hanches:.0078}}[s];
  const imc=poids?poids/Math.pow(tailleCm/100,2):null;
  const dImc=imc?clamp(imc,16,40)-22:0;
  const out={imc:imc?Math.round(imc*10)/10:null};
  for(const k of ['poitrine','taille','hanches']) out[k]=tailleCm*(base[k]+slope[k]*dImc);
  return out;
}
// Garde-fous durs + réconciliation silhouette/statistique.
// Test réel 2026-12-14 (homme, mètre : 90/90, pro : seat 106,3) : notre
// silhouette donnait 92,7 / 77,4 / 132,7. Les anciennes plages par stature
// (hanches jusqu'à 0,80×stature) laissaient passer 132,7 sans alerte.
// Ici : plages resserrées, écart à l'estimation statistique, et rapports
// croisés taille/poitrine, hanches/taille, hanches/poitrine. Toute valeur
// aberrante est remplacée par l'estimation, marquée confiance basse —
// jamais affichée telle quelle.
function reconcileCircumferences(raw,tailleCm,poids,sexe){
  const stats=statisticalCircumferences(tailleCm,poids,sexe);
  const s=sexe==='homme'?'homme':sexe==='femme'?'femme':'inconnu';
  const ABS={poitrine:[.42,.68],taille:[.34,.64],hanches:[.45,.70]};
  const values={}, corrections=[];
  for(const k of ['poitrine','taille','hanches']){
    const r=raw[k], stat=stats[k];
    const [lo,hi]=ABS[k];
    if(!r||!(r.v>0)){
      values[k]={v:stat,conf:'basse',src:'estimation morphologique (silhouette absente)'};
      corrections.push(k+': silhouette absente → estimation'); continue;
    }
    if(r.v<tailleCm*lo||r.v>tailleCm*hi){
      values[k]={v:stat,conf:'basse',src:'estimation morphologique (silhouette hors plage plausible)'};
      corrections.push(k+': '+r.v.toFixed(1)+' hors plage ['+(tailleCm*lo).toFixed(0)+'-'+(tailleCm*hi).toFixed(0)+'] → estimation '+stat.toFixed(1)); continue;
    }
    const dev=Math.abs(r.v-stat)/stat;
    // Avec poids, l'estimation est un vrai contrôle : écart >12 % = silhouette
    // rejetée. Sans poids elle est plus faible : seuil 15 %, pondération moindre.
    const rejectAt=poids?0.12:0.15;
    if(dev>rejectAt){
      values[k]={v:stat,conf:'basse',src:'estimation morphologique (silhouette incohérente avec '+(poids?'le poids/IMC':'la morphologie')+')'};
      corrections.push(k+': silhouette '+r.v.toFixed(1)+' vs estimation '+stat.toFixed(1)+' (écart '+Math.round(dev*100)+' %) → estimation'); continue;
    }
    if(dev<=0.06){
      const w=poids?0.85:0.90;
      values[k]={v:r.v*w+stat*(1-w),conf:'moyenne',
        src:'photo face+profil'+(poids?' · contrôlée par le poids':'')};
    }else{
      const w=poids?0.65:0.70;
      values[k]={v:r.v*w+stat*(1-w),conf:'basse',
        src:'photo face+profil · corrigée par estimation (écart '+Math.round(dev*100)+' %)'};
      corrections.push(k+': écart silhouette/estimation '+Math.round(dev*100)+' % → moyenne pondérée');
    }
  }
  // Rapports croisés : bornes larges mais réelles, resserrées si IMC élevé
  // (une taille très inférieure à la poitrine n'existe pas à IMC normal+).
  const imc=stats.imc||22;
  const RATIO={
    taillePoitrine:s==='femme'?[.60,1.04]:s==='homme'?[.72,1.10]:[.65,1.06],
    hanchesTaille:s==='femme'?[.92,1.48]:s==='homme'?[.94,1.34]:[.93,1.42],
    hanchesPoitrine:s==='femme'?[.86,1.30]:s==='homme'?[.90,1.24]:[.88,1.28]
  };
  if(imc>=27) RATIO.taillePoitrine[0]=Math.max(RATIO.taillePoitrine[0],s==='homme'?0.84:0.76);
  const pairs=[['taille','poitrine',RATIO.taillePoitrine],
               ['hanches','taille',RATIO.hanchesTaille],
               ['hanches','poitrine',RATIO.hanchesPoitrine]];
  for(let pass=0;pass<3;pass++){
    let changed=false;
    for(const [a,b,[lo,hi]] of pairs){
      const ratio=values[a].v/values[b].v;
      if(ratio>=lo&&ratio<=hi) continue;
      // Le coupable est celui qui s'écarte le plus de son estimation.
      const devA=Math.abs(Math.log(values[a].v/stats[a]));
      const devB=Math.abs(Math.log(values[b].v/stats[b]));
      const culprit=devA>=devB?a:b;
      corrections.push('rapport '+a+'/'+b+'='+ratio.toFixed(2)+' hors ['+lo+'-'+hi+'] → '+culprit+' remplacée par estimation '+stats[culprit].toFixed(1));
      values[culprit]={v:stats[culprit],conf:'basse',src:'estimation morphologique (rapport '+a+'/'+b+' implausible)'};
      changed=true;
    }
    if(!changed) break;
  }
  return {values,stats,corrections};
}
let lastDiagnostic=null;
function computeMesures(){
  const tailleCm=+$('f-taille').value, poids=+$('f-poids').value||null;
  const sexe=$('f-sexe')?.value||'';
  const F=state.face.landmarks, P=state.profil.landmarks;
  // Échelle par photo. Facteur corrigé après le test réel : la distance
  // nez/oreille→chevilles vaut ≈ 90,5 % de la stature (sommet du crâne
  // ≈ 6,5 % au-dessus du nez, malléole ≈ 4 % au-dessus du sol), pas 93,5 %
  // qui gonflait toutes les mesures de ~3 %. Chaque photo a SA propre
  // échelle (distance caméra différente de face et de profil).
  const SCALE_FACTOR=0.905;
  const scaleFor=(lm,img)=>{
    const topY=Math.min(lm[0].y, lm[7]?.y??lm[0].y, lm[8]?.y??lm[0].y), ankleY=(lm[27].y+lm[28].y)/2;
    const bodyFrac=Math.max(.3,ankleY-topY);
    return { cmPerFrac:(tailleCm*SCALE_FACTOR)/bodyFrac, facteur:SCALE_FACTOR,
             aspect:img.naturalWidth/img.naturalHeight, topY, ankleY, bodyFrac };
  };
  const sF=scaleFor(F,state.face.img), sP=scaleFor(P,state.profil.img);
  const dCm=(a,b)=>dist({x:a.x*sF.aspect,y:a.y},{x:b.x*sF.aspect,y:b.y})*sF.cmPerFrac;
  const round=v=>Math.round(v*10)/10;
  const m=(label,valeur,confiance,source)=>({label,valeur:valeur?round(valeur):null,confiance,source});

  const shoulderMid=mid(F[11],F[12]), hipMid=mid(F[23],F[24]);
  const levelPoint=(lm,t)=>{
    const s=mid(lm[11],lm[12]), h=mid(lm[23],lm[24]);
    return { y:s.y+(h.y-s.y)*t, x:s.x+(h.x-s.x)*t };
  };
  // Bornes anatomiques de la largeur de face : demi-largeur maximale du torse
  // déduite des landmarks épaules/hanches, + coupure au bord interne des
  // bras/mains proches du niveau mesuré (le masque les fusionne au bassin).
  const faceBounds=(lvl,p)=>{
    const shoulderW=Math.abs(F[11].x-F[12].x), hipW=Math.abs(F[23].x-F[24].x);
    const maxHalf={poitrine:Math.max(shoulderW*.50,hipW*.88),
                   taille:Math.max(hipW*.80,shoulderW*.43),
                   hanches:Math.max(hipW*.90,shoulderW*.50)}[lvl];
    let left=p.x-maxHalf, right=p.x+maxHalf;
    for(const i of [13,14,15,16]){
      const a=F[i];
      if(Math.abs(a.y-p.y)>0.10) continue;
      if(a.x<p.x-maxHalf*.55) left=Math.max(left,a.x+0.018);
      if(a.x>p.x+maxHalf*.55) right=Math.min(right,a.x-0.018);
    }
    return {left,right,maxHalf};
  };
  // Bornes de profondeur profil : la profondeur du torse ne dépasse pas
  // ~0,86-0,96× sa largeur de face ; un bras le long du corps gonfle le
  // masque au-delà. Coupure aussi au bord interne du poignet s'il est
  // nettement devant/derrière le torse.
  const profilBounds=(lvl,p,largeurFaceCm)=>{
    const capRatio={poitrine:.86,taille:.92,hanches:.96}[lvl];
    const maxHalf=largeurFaceCm? (largeurFaceCm*capRatio/2)/(sP.aspect*sP.cmPerFrac) : 0.16;
    let left=p.x-maxHalf, right=p.x+maxHalf;
    for(const i of [15,16]){
      const a=P[i];
      if(Math.abs(a.y-p.y)>0.10) continue;
      if(a.x<p.x-0.055) left=Math.max(left,a.x+0.018);
      if(a.x>p.x+0.055) right=Math.min(right,a.x-0.018);
    }
    return {left,right,maxHalf};
  };
  const measureCandidate=(lvl,t)=>{
    const pF=levelPoint(F,t), pP=levelPoint(P,t);
    const bF=faceBounds(lvl,pF);
    const silF=boundedSilhouetteWidth(state.face.mask,pF.y,pF.x,bF.left,bF.right);
    const largeurFaceCm=silF?silF.widthFrac*sF.aspect*sF.cmPerFrac:null;
    const bP=profilBounds(lvl,pP,largeurFaceCm);
    const silP=boundedSilhouetteWidth(state.profil.mask,pP.y,pP.x,bP.left,bP.right);
    const profondeurProfilCm=silP?silP.widthFrac*sP.aspect*sP.cmPerFrac:null;
    return { t, niveauFace:pF, niveauProfil:pP,
      largeurFaceCm, profondeurProfilCm,
      largeurFaceBruteCm:silF?silF.rawWidthFrac*sF.aspect*sF.cmPerFrac:null,
      profondeurProfilBruteCm:silP?silP.rawWidthFrac*sP.aspect*sP.cmPerFrac:null,
      silhouetteFaceCoupee:!!silF?.trimmed, silhouetteProfilCoupee:!!silP?.trimmed,
      bornesFace:bF, bornesProfil:bP,
      circonferenceCm:(largeurFaceCm&&profondeurProfilCm)?ellipseCirc(largeurFaceCm,profondeurProfilCm):null };
  };
  // Niveaux échantillonnés entre épaules (t=0) et hanches (t=1) :
  // poitrine = médiane (robustesse), taille = point le plus étroit entre
  // côtes et hanches, hanches = maximum autour du bassin/siège.
  const LEVEL_CANDIDATES={poitrine:[.24,.30,.36],taille:[.54,.60,.66],hanches:[.94,1.00,1.06]};
  const diagNiveaux={}, rawCirc={};
  for(const lvl of ['poitrine','taille','hanches']){
    const cands=LEVEL_CANDIDATES[lvl].map(t=>measureCandidate(lvl,t)).filter(c=>c.circonferenceCm);
    let chosen=null;
    if(cands.length){
      const sorted=[...cands].sort((a,b)=>a.circonferenceCm-b.circonferenceCm);
      chosen=lvl==='taille'?sorted[0]:lvl==='hanches'?sorted[sorted.length-1]:sorted[Math.floor(sorted.length/2)];
    }
    rawCirc[lvl]=chosen?{v:chosen.circonferenceCm,conf:'moyenne',src:'photo face+profil'}:null;
    diagNiveaux[lvl]={candidats:cands,niveauRetenu:chosen?.t??null,
      largeurFaceCm:chosen?.largeurFaceCm??null,
      profondeurProfilCm:chosen?.profondeurProfilCm??null,
      circonferenceSilhouetteCm:chosen?.circonferenceCm??null,retenue:null};
  }
  const reconciled=reconcileCircumferences(rawCirc,tailleCm,poids,sexe);
  for(const lvl of ['poitrine','taille','hanches']){
    diagNiveaux[lvl].estimationStatistiqueCm=reconciled.stats[lvl];
    diagNiveaux[lvl].retenue=reconciled.values[lvl].src;
    diagNiveaux[lvl].valeurFinaleCm=reconciled.values[lvl].v;
  }
  const poitrine=reconciled.values.poitrine, tailleM=reconciled.values.taille, hanches=reconciled.values.hanches;
  const imc=reconciled.stats.imc||22;
  const couRatio=(sexe==='homme'?0.215:sexe==='femme'?0.190:0.202)+0.0015*(clamp(imc,16,40)-22);
  const brasRatio=sexe==='homme'?0.35:sexe==='femme'?0.32:0.335;
  const coupeVal=flowMode==='test'?'normal':flowMode==='public'?(publicAtelier?.settings?.aisanceDefaut||'normal'):$('f-coupe').value;
  const coupeFactor={'ajuste':0,'normal':2,'fluide':5,'tres-ample':9}[coupeVal]??2;

  const toutes=[
    m('Tour de poitrine',poitrine.v,poitrine.conf,poitrine.src),
    m('Tour de taille',tailleM.v,tailleM.conf,tailleM.src),
    m('Tour de hanches',hanches.v,hanches.conf,hanches.src),
    m('Largeur d\'épaules',dCm(F[11],F[12])*1.12,'haute','points du corps'),
    m('Longueur de manche',(dCm(F[11],F[13])+dCm(F[13],F[15])+dCm(F[12],F[14])+dCm(F[14],F[16]))/2,'haute','points du corps'),
    m('Longueur dos',dCm(shoulderMid,hipMid)*0.92,'moyenne','points du corps'),
    m('Entrejambe',(dCm(F[23],F[25])+dCm(F[25],F[27])+dCm(F[24],F[26])+dCm(F[26],F[28]))/2*0.94,'haute','points du corps'),
    m('Tour de cou',tailleCm*couRatio,'basse','estimation'),
    m('Tour de bras',poitrine.v*brasRatio,'basse','estimation'),
    m('Aisance de coupe conseillée (cm à ajouter)',coupeFactor,'haute','préférence cliente'),
    m('Hauteur totale',tailleCm,'haute','déclarée')
  ];
  // Ne garder que les mesures demandées par l'atelier (+ aisance et hauteur).
  // Calibration de l'atelier : coefficients issus de la comparaison au mètre
  // ruban (Paramètres → Calibration), appliqués en transparence.
  const calAtelier=(flowMode==='test'?null:flowMode==='public'?publicAtelier:currentAtelier());
  const coefs=calAtelier?.settings?.calibration?.coefficients||{};
  for(const x of toutes){
    const c=coefs[x.label];
    if(c&&x.valeur!=null&&!x.label.startsWith('Aisance')&&x.label!=='Hauteur totale'){
      x.valeur=round(x.valeur*c); x.source+=' · calibrée';
    }
  }
  const demandees=calAtelier?.settings?.mesures;
  // Diagnostic sans photo : de quoi rejouer le calcul hors ligne et voir
  // exactement où il déraille (échelle, silhouette, repli morphologique).
  // Il ne vit qu'en mémoire et n'est copié que si l'utilisateur le demande.
  const pts=lm=>lm.map(p=>({x:Math.round(p.x*10000)/10000,y:Math.round(p.y*10000)/10000,
    v:p.visibility!=null?Math.round(p.visibility*100)/100:null}));
  lastDiagnostic={
    type:'ateliermesures-diagnostic',version:2,date:new Date().toISOString(),
    tailleDeclareeCm:tailleCm,poidsKg:poids,sexe:sexe||null,imc:reconciled.stats.imc,corrections:reconciled.corrections,
    images:{
      face:{largeur:state.face.img.naturalWidth,hauteur:state.face.img.naturalHeight,
        masque:state.face.mask?{largeur:state.face.mask.width,hauteur:state.face.mask.height}:null},
      profil:{largeur:state.profil.img.naturalWidth,hauteur:state.profil.img.naturalHeight,
        masque:state.profil.mask?{largeur:state.profil.mask.width,hauteur:state.profil.mask.height}:null}
    },
    echelles:{face:sF,profil:sP},
    niveaux:diagNiveaux,
    pointsFace:pts(F),pointsProfil:pts(P),
    mesures:toutes
  };
  return demandees? toutes.filter(x=>demandees.includes(x.label)||x.label.startsWith('Aisance')||x.label==='Hauteur totale') : toutes;
}

// Surface de test du moteur (aucune donnée, fonctions pures uniquement).
window.AtelierMesuresEngine={ellipseCirc,boundedSilhouetteWidth,statisticalCircumferences,
  reconcileCircumferences,evaluatePose};
$('btn-analyser').addEventListener('click',()=>{
  try{ state.mesures=computeMesures(); showResultats(); }
  catch(e){ console.error(e); alert('Calcul impossible avec ces photos. Reprenez-les ou passez en saisie manuelle.'); }
});
$('btn-copy-diagnostic')?.addEventListener('click',async()=>{
  const feedback=$('diagnostic-feedback'), zone=$('diagnostic-text');
  if(!lastDiagnostic){ feedback.textContent='Aucun diagnostic disponible pour ce calcul.'; return; }
  const texte=JSON.stringify(lastDiagnostic,null,1);
  try{
    await navigator.clipboard.writeText(texte);
    zone.classList.add('hidden');
    feedback.textContent='Diagnostic copié — collez-le dans votre message. Il ne contient aucune photo.';
  }catch(e){
    // Presse-papiers refusé (contexte non sécurisé, permission) : on affiche
    // le texte pour une copie manuelle plutôt que de perdre le diagnostic.
    zone.value=texte; zone.classList.remove('hidden'); zone.focus(); zone.select();
    feedback.textContent='Copie automatique impossible : le diagnostic est affiché ci-dessus, copiez-le manuellement.';
  }
});
$('btn-manuel').addEventListener('click',()=>{
  const tailleCm=+$('f-taille').value;
  const labels=(flowMode!=='test'&&currentAtelier()?.settings?.mesures?.length?currentAtelier().settings.mesures:MESURES_DISPONIBLES);
  state.mesures=labels.map(l=>({label:l,valeur:null,confiance:'basse',source:'saisie manuelle'}));
  state.mesures.push({label:'Hauteur totale',valeur:tailleCm,confiance:'haute',source:'déclarée'});
  showResultats();
});

function showResultats(){
  $('res-title').innerHTML=(flowMode==='test'?'Vos mesures de test'+($('f-nom').value.trim()?' — '+escapeHtml($('f-nom').value):''):flowMode==='public'?'Vos mesures — '+escapeHtml($('f-nom').value):'Fiche mesures — '+escapeHtml($('f-nom').value));
  document.querySelector('#table-mesures tbody').innerHTML=state.mesures.map((m,i)=>`
    <tr><td>${escapeHtml(m.label)}</td>
    <td><input type="number" step="0.1" data-i="${i}" value="${m.valeur??''}" placeholder="—"></td>
    <td class="col-tech ${flowMode==='public'?'hidden':''}"><span class="conf ${m.confiance}">${m.confiance}</span></td>
    <td class="col-tech col-source ${flowMode==='public'?'hidden':''}">${escapeHtml(m.source)}</td></tr>`).join('');
  if (flowMode === 'test') clearPhotos(); // test : photos libérées dès les résultats affichés
  setStep(3);
}


// ============================================================
// v4 — accueil public, onboarding, légal, calibration, robustesse
// ============================================================

// ---------- Toasts ----------
function toast(message, type = 'ok') {
  const box = $('toasts'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 6500 : 4200);
}

// ---------- Modale de confirmation (remplace confirm()) ----------
function confirmModal(title, text) {
  return new Promise(resolve => {
    const modal = $('modal');
    $('modal-title').textContent = title;
    $('modal-text').textContent = text;
    modal.classList.remove('hidden');
    const done = v => { modal.classList.add('hidden'); cleanup(); resolve(v); };
    const onConfirm = () => done(true), onCancel = () => done(false);
    const onKey = e => { if (e.key === 'Escape') done(false); };
    const onBackdrop = e => { if (e.target === modal) done(false); };
    function cleanup() {
      $('modal-confirm').removeEventListener('click', onConfirm);
      $('modal-cancel').removeEventListener('click', onCancel);
      document.removeEventListener('keydown', onKey);
      modal.removeEventListener('click', onBackdrop);
    }
    $('modal-confirm').addEventListener('click', onConfirm);
    $('modal-cancel').addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey);
    modal.addEventListener('click', onBackdrop);
    $('modal-cancel').focus();
  });
}

// ---------- Validation visuelle ----------
function markInvalid(id) {
  const el = $(id); if (!el) return;
  el.classList.add('invalid'); el.focus();
  el.addEventListener('input', () => el.classList.remove('invalid'), { once: true });
}

// ---------- Accueil public → auth ----------
function gotoAuth(tab) {
  showView('auth');
  document.querySelector(`.auth-tab[data-auth="${tab}"]`)?.click();
}
document.querySelectorAll('[data-goto-auth]').forEach(b =>
  b.addEventListener('click', () => gotoAuth(b.dataset.gotoAuth)));
$('btn-landing-demo')?.addEventListener('click', async () => {
  const demo = await seedDemo();
  Session.set({ role: 'atelier', atelierId: demo.id }); renderNav(); showView('dashboard');
  toast('Démo ouverte : espace de l\'atelier d\'exemple.');
});

// ---------- Onboarding atelier ----------
function obShow(n) {
  [1, 2, 3].forEach(i => {
    $('ob-step' + i).classList.toggle('on', i === n);
    $('ob-panel-' + i).classList.toggle('hidden', i !== n);
  });
  window.scrollTo(0, 0);
}
function startOnboarding(atelier) {
  $('ob-specialite').value = atelier.specialite || 'Robes et abayas';
  $('ob-aisance').value = atelier.settings?.aisanceDefaut || 'normal';
  const sel = atelier.settings?.mesures || MESURES_DISPONIBLES;
  $('ob-mesures').innerHTML = MESURES_DISPONIBLES.map(m =>
    `<label><input type="checkbox" value="${escapeHtml(m)}" ${sel.includes(m) ? 'checked' : ''}> ${escapeHtml(m)}</label>`).join('');
  const link = location.origin + location.pathname + '?atelier=' + encodeURIComponent(atelier.slug) + '&nom=' + encodeURIComponent(atelier.nom);
  $('ob-link').value = link;
  $('ob-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(
    `Bonjour, pour préparer votre pièce, prenez vos mesures en 2 minutes avec ce lien : ${link}\nVos photos ne sont stockées nulle part : elles servent uniquement au calcul, sur votre téléphone, et sont effacées dès la mesure terminée.`);
  obShow(1);
  showView('onboarding');
}
function saveOnboarding(patch) {
  const a = currentAtelier(); if (!a) return;
  const all = DB.ateliers(); const x = all.find(y => String(y.id) === String(a.id));
  Object.assign(x, patch); DB.saveAteliers(all); renderNav();
  if (BACKEND.on) {
    apiCall('atelier.php?action=settings', { method: 'POST', body: {
      nom: x.nom, specialite: x.specialite, settings: x.settings } })
      .then(r => cacheRemoteUser(r.user)).catch(e => console.warn('Onboarding serveur', e));
  }
}
$('ob-next-1')?.addEventListener('click', () => {
  const a = currentAtelier();
  saveOnboarding({ specialite: $('ob-specialite').value,
    settings: { ...(a.settings || {}), aisanceDefaut: $('ob-aisance').value, mesures: a.settings?.mesures || [...MESURES_DISPONIBLES] } });
  obShow(2);
});
$('ob-back-2')?.addEventListener('click', () => obShow(1));
$('ob-next-2')?.addEventListener('click', () => {
  const mesures = [...document.querySelectorAll('#ob-mesures input:checked')].map(i => i.value);
  if (!mesures.length) return toast('Gardez au moins une mesure.', 'error');
  const a = currentAtelier();
  saveOnboarding({ settings: { ...(a.settings || {}), mesures } });
  obShow(3);
});
document.querySelectorAll('[data-ob-skip]').forEach(b => b.addEventListener('click', () => {
  showView('dashboard'); toast('Vous pourrez régler tout cela dans Paramètres.');
}));
$('ob-copy')?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('ob-link').value); }
  catch { $('ob-link').select(); document.execCommand('copy'); }
  $('ob-copy-feedback').textContent = 'Lien copié.';
  toast('Lien cliente copié.');
});
$('ob-finish')?.addEventListener('click', () => {
  showView('dashboard');
  toast('Votre atelier est prêt. Envoyez votre lien à votre première cliente.');
});

// ---------- Pages légales (modèles) ----------
const LEGAL = {
  mentions: `<h1>Mentions légales</h1>
    <p class="modele">Modèle à valider juridiquement avant mise en production commerciale. Remplacez les champs entre crochets par vos informations réelles.</p>
    <h2>Éditeur du service</h2>
    <p>[Nom / raison sociale], [forme juridique], [adresse], [SIRET], [email de contact]. Directeur de la publication : [nom].</p>
    <h2>Hébergement</h2>
    <p>Le site est hébergé par [hébergeur, adresse]. En version démo, l'application fonctionne entièrement dans le navigateur : aucune donnée n'est transmise à un serveur.</p>
    <h2>Propriété intellectuelle</h2>
    <p>L'ensemble des contenus, textes et éléments graphiques du service est protégé. Toute reproduction non autorisée est interdite.</p>
    <h2>Responsabilité</h2>
    <p>Les mesures calculées sont des estimations destinées à préparer un premier essayage. L'atelier reste responsable de leur vérification avant toute découpe de tissu.</p>`,
  confidentialite: `<h1>Confidentialité et RGPD</h1>
    <p class="modele">Modèle à valider juridiquement avant mise en production commerciale.</p>
    <h2>Photos : aucun stockage, aucun envoi</h2>
    <p>Les photos prises pendant la mesure sont traitées <strong>uniquement sur l'appareil de la cliente</strong>,
    dans son navigateur. Elles ne sont ni envoyées à un serveur, ni stockées, ni visibles par l'atelier ou par
    l'éditeur du service. Elles sont effacées dès la mesure terminée. Seules les mesures (des chiffres) sont conservées.</p>
    <h2>Données conservées</h2>
    <ul>
      <li>Compte atelier : nom, email, spécialité, plan, réglages.</li>
      <li>Fiches clientes : prénom ou nom, téléphone si renseigné, taille, poids si renseigné, pièce, mesures, notes de l'atelier, statut de commande.</li>
      <li>En version démo, ces données vivent uniquement dans le navigateur de l'appareil utilisé (stockage local) et peuvent être effacées en vidant les données du navigateur ou en supprimant les fiches.</li>
    </ul>
    <h2>Finalité et base légale</h2>
    <p>Ces données servent uniquement à la confection sur-mesure demandée par la cliente (exécution du contrat entre la cliente et l'atelier).</p>
    <h2>Vos droits</h2>
    <p>Conformément au RGPD, vous disposez d'un droit d'accès, de rectification, d'effacement et d'opposition sur vos données.
    Adressez votre demande à l'atelier concerné ou à [email de contact]. En production, l'hébergement des données sera situé dans l'Union européenne.</p>
    <h2>Cookies</h2>
    <p>Le service n'utilise aucun cookie publicitaire ni traceur tiers. Seul le stockage local du navigateur conserve la session et les fiches en mode démo.</p>`,
  cgu: `<h1>Conditions générales d'utilisation</h1>
    <p class="modele">Modèle à valider juridiquement avant mise en production commerciale.</p>
    <h2>Objet</h2>
    <p>AtelierMesures permet aux ateliers de sur-mesure de collecter les mesures de leurs clientes à distance, via une capture photo guidée traitée sur l'appareil de la cliente.</p>
    <h2>Plans et limites</h2>
    <p>Plan Essai gratuit : 10 fiches par mois. Plan Atelier : 39 €/mois, 100 fiches par mois. Plan Pro : 79 €/mois, fiches illimitées. Sans engagement, résiliable à tout moment.</p>
    <h2>Précision des mesures</h2>
    <p>Les mesures sont des estimations (premier essayage à distance), pas des valeurs millimétriques garanties.
    L'atelier doit les vérifier, notamment celles signalées en confiance basse, avant toute découpe.</p>
    <h2>Obligations de l'atelier</h2>
    <p>L'atelier s'engage à informer ses clientes de l'usage de leurs mesures, à ne conserver que les données nécessaires à la commande et à respecter le RGPD.</p>
    <h2>Disponibilité</h2>
    <p>Le service est fourni « en l'état » en version démo locale. En production, l'éditeur s'efforcera d'assurer une disponibilité continue sans garantie absolue.</p>`
};
let legalReturn = 'landing';
document.querySelectorAll('[data-legal]').forEach(b => b.addEventListener('click', () => {
  legalReturn = currentView === 'legal' ? legalReturn : currentView;
  $('legal-content').innerHTML = LEGAL[b.dataset.legal] || '';
  showView('legal');
}));
$('btn-legal-back')?.addEventListener('click', () => showView(legalReturn === 'legal' ? 'landing' : legalReturn));

// ---------- Calibration atelier ----------
function renderCalibration() {
  const a = currentAtelier(); if (!a) return;
  const fiches = DB.fichesAtelier(a.id).filter(f => f.mesures.some(m => m.valeur != null));
  const sel = $('cal-fiche'), cur = sel.value;
  sel.innerHTML = '<option value="">Choisir une fiche…</option>' + fiches.map(f =>
    `<option value="${f.id}">${escapeHtml(f.nom)} — ${escapeHtml(f.piece)} (${new Date(f.date).toLocaleDateString('fr-FR')})</option>`).join('');
  sel.value = fiches.some(f => f.id === cur) ? cur : '';
  renderCalTable();
  renderCalCurrent(a);
}
function renderCalCurrent(a) {
  const cal = a.settings?.calibration;
  const box = $('cal-current');
  if (!cal?.coefficients || !Object.keys(cal.coefficients).length) {
    box.innerHTML = '<p class="hint">Aucune calibration enregistrée : les mesures sont affichées sans ajustement.</p>';
    return;
  }
  box.innerHTML = `<h3>Coefficients actuels</h3>
    <p class="hint">Issus de ${cal.nbReferences || 1} fiche(s) de référence, dernière calibration le ${new Date(cal.date).toLocaleDateString('fr-FR')}.
    Écart moyen constaté avant ajustement : ${cal.ecartMoyen ?? '—'} cm.</p>
    <table class="cal-table"><thead><tr><th>Mesure</th><th>Coefficient</th><th>Effet</th></tr></thead>
    <tbody>${Object.entries(cal.coefficients).map(([label, c]) =>
      `<tr><td>${escapeHtml(label)}</td><td>× ${c.toFixed(3)}</td><td>${c >= 1 ? '+' : ''}${((c - 1) * 100).toFixed(1)} %</td></tr>`).join('')}</tbody></table>`;
}
function renderCalTable() {
  const id = $('cal-fiche').value;
  const wrap = $('cal-table-wrap');
  $('btn-cal-save').disabled = !id;
  if (!id) { wrap.innerHTML = '<p class="hint">Choisissez une fiche prise avec l\'application, puis saisissez vos mesures au mètre ruban en face de chaque valeur.</p>'; return; }
  const f = DB.fiches().find(x => x.id === id); if (!f) return;
  wrap.innerHTML = `<table class="cal-table"><thead><tr><th>Mesure</th><th>Application (cm)</th><th>Votre mètre ruban (cm)</th><th>Écart</th></tr></thead>
    <tbody>${f.mesures.filter(m => m.valeur != null && !m.label.startsWith('Aisance') && m.label !== 'Hauteur totale').map(m =>
      `<tr><td>${escapeHtml(m.label)}</td><td>${m.valeur}</td>
       <td><input type="number" step="0.1" min="5" max="300" data-cal-label="${escapeHtml(m.label)}" data-cal-app="${m.valeur}" placeholder="—" aria-label="Mesure réelle ${escapeHtml(m.label)}"></td>
       <td data-cal-ecart>—</td></tr>`).join('')}</tbody></table>`;
  wrap.querySelectorAll('[data-cal-label]').forEach(inp => inp.addEventListener('input', () => {
    const cell = inp.closest('tr').querySelector('[data-cal-ecart]');
    const reel = parseFloat(inp.value), app = parseFloat(inp.dataset.calApp);
    if (isNaN(reel)) { cell.textContent = '—'; cell.className = ''; return; }
    const ecart = Math.round((reel - app) * 10) / 10;
    cell.textContent = (ecart > 0 ? '+' : '') + ecart + ' cm';
    cell.className = Math.abs(ecart) <= 2 ? 'ecart-ok' : 'ecart-ko';
  }));
}
$('cal-fiche')?.addEventListener('change', renderCalTable);
$('btn-cal-save')?.addEventListener('click', () => {
  const a = currentAtelier(); if (!a) return;
  const saisies = [...document.querySelectorAll('[data-cal-label]')]
    .map(inp => ({ label: inp.dataset.calLabel, app: parseFloat(inp.dataset.calApp), reel: parseFloat(inp.value) }))
    .filter(x => !isNaN(x.reel) && x.app > 0);
  if (saisies.length < 2) return toast('Saisissez au moins 2 mesures réelles au mètre ruban.', 'error');
  const prev = a.settings?.calibration || { coefficients: {}, nbReferences: 0 };
  const n = prev.nbReferences || 0;
  const coefficients = { ...prev.coefficients };
  let sommeEcarts = 0;
  for (const x of saisies) {
    const ratio = x.reel / x.app;
    // Moyenne pondérée avec les calibrations précédentes, bornée pour éviter
    // qu'une saisie aberrante ne dérègle toutes les fiches suivantes.
    const ancien = coefficients[x.label] || 1;
    coefficients[x.label] = Math.max(0.85, Math.min(1.18, (ancien * n + ratio) / (n + 1)));
    sommeEcarts += Math.abs(x.reel - x.app);
  }
  const all = DB.ateliers(); const at = all.find(y => y.id === a.id);
  at.settings = { ...(at.settings || {}), calibration: {
    coefficients, nbReferences: n + 1, date: new Date().toISOString(),
    ecartMoyen: Math.round(sommeEcarts / saisies.length * 10) / 10 } };
  DB.saveAteliers(all);
  renderCalCurrent(at);
  if (BACKEND.on) {
    apiCall('atelier.php?action=calibration', { method: 'POST', body: at.settings.calibration })
      .then(r => cacheRemoteUser(r.user))
      .catch(e => toast('Calibration locale OK, envoi serveur échoué : ' + e.message, 'error'));
  }
  toast(`Calibration enregistrée : écart moyen ${at.settings.calibration.ecartMoyen} cm, coefficients appliqués aux nouvelles fiches.`);
});
$('btn-cal-reset')?.addEventListener('click', async () => {
  const a = currentAtelier(); if (!a) return;
  if (!await confirmModal('Réinitialiser la calibration ?', 'Les coefficients d\'ajustement seront supprimés et les nouvelles fiches reviendront aux valeurs brutes de l\'application.')) return;
  const all = DB.ateliers(); const at = all.find(y => y.id === a.id);
  if (at.settings) delete at.settings.calibration;
  DB.saveAteliers(all); renderCalCurrent(at);
  if (BACKEND.on) apiCall('atelier.php?action=calibration', { method: 'POST', body: { reset: true } })
    .then(r => cacheRemoteUser(r.user)).catch(e => toast(e.message, 'error'));
  toast('Calibration réinitialisée.');
});

// ============================================================
// Couche API — point d'accroche backend (voir BACKEND.md)
// Aujourd'hui : implémentation locale via DB (localStorage).
// Demain : remplacer chaque méthode par un appel HTTP authentifié
// (ex. Supabase) sans toucher à l'interface ni au moteur de calcul.
// ============================================================
const API = {
  // Auth atelier — futur : POST /auth/login, POST /auth/register (JWT/session serveur)
  async login(email, password) {
    const a = DB.atelierByEmail(email);
    if (!a || a.passwordHash !== await hashPassword(password)) throw new Error('identifiants');
    return a;
  },
  async register(data) {
    const a = await makeAtelier(data);
    const all = DB.ateliers(); all.push(a); DB.saveAteliers(all);
    return a;
  },
  // Fiches — futur : GET/POST/PATCH/DELETE /fiches (RLS par atelier)
  async listFiches(atelierId) { return DB.fichesAtelier(atelierId); },
  async createFiche(fiche) { DB.addFiche(fiche); return fiche; },
  async updateFiche(id, patch) { DB.updateFiche(id, patch); },
  async deleteFiche(id) { DB.deleteFiche(id); },
  // Réception fiche cliente — futur : POST public /public/:slug/fiches
  // (le lien cliente enverra directement la fiche, fini le récap WhatsApp)
  async submitPublicFiche(slug, fiche) {
    const a = DB.atelierBySlug(slug);
    if (a) { fiche.atelierId = a.id; DB.addFiche(fiche); return { recue: true }; }
    return { recue: false, raison: 'atelier introuvable sur cet appareil (backend requis)' };
  },
  // Plans/paiement — futur : Stripe Checkout + webhooks, quotas côté serveur
  planOf(atelier) { return PLANS[atelier.plan]; }
};

// ============================================================
// Backend réel (o2switch/PHP) avec repli démo local automatique.
// Détection : GET api/health.php. Si l'API répond, auth/fiches/paramètres
// passent par le serveur (sessions + CSRF) et un cache local synchronisé
// alimente l'interface existante. Sinon (GitHub Pages), mode démo local.
// Aucune photo ne transite : l'API ne reçoit que des chiffres.
// ============================================================
const BACKEND = { on: false, csrf: null, user: null };

async function apiCall(path, { method = 'GET', body = null } = {}) {
  const res = await fetch('api/' + path, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(BACKEND.csrf ? { 'X-CSRF-Token': BACKEND.csrf } : {}) },
    body: body ? JSON.stringify(body) : null,
  });
  let data = {};
  try { data = await res.json(); } catch { /* réponse non JSON */ }
  if (!res.ok || data.ok === false) throw new Error(data.error || ('Erreur serveur (' + res.status + ')'));
  if (data.csrf) BACKEND.csrf = data.csrf;
  return data;
}

function cacheRemoteUser(u) {
  if (!u) return;
  BACKEND.user = u;
  const atelier = { ...u, id: String(u.id),
    settings: { ...(u.settings || {}), calibration: u.calibration || undefined } };
  const others = DB.ateliers().filter(a => String(a.id) !== String(u.id));
  DB.saveAteliers([atelier, ...others]);
}
async function refreshRemoteCache() {
  if (!BACKEND.on || !BACKEND.user) return;
  if (BACKEND.user.role === 'admin') {
    const r = await apiCall('admin.php?action=stats');
    DB.saveAteliers(r.ateliers.map(a => ({ ...a, id: String(a.id),
      settings: { ...(a.settings || {}), calibration: a.calibration || undefined } })));
    DB.saveFiches(r.fiches.map(f => ({ ...f, id: String(f.id), atelierId: String(f.atelierId) })));
  } else {
    const r = await apiCall('fiches.php?action=list');
    DB.saveFiches(r.fiches.map(f => ({ ...f, id: String(f.id), atelierId: String(f.atelierId) })));
  }
}
async function enterRemoteSession(user, { onboarding = false } = {}) {
  cacheRemoteUser(user);
  Session.set({ role: user.role, atelierId: String(user.id) });
  await refreshRemoteCache();
  renderNav();
  if (user.role === 'admin') showView('admin');
  else if (onboarding) startOnboarding(currentAtelier());
  else showView('dashboard');
}
async function remoteLogin(email, password) {
  try {
    const r = await apiCall('auth.php?action=login', { method: 'POST', body: { email, password } });
    await enterRemoteSession(r.user);
    toast('Bienvenue, ' + r.user.nom + '.');
  } catch (e) { authError(e.message); }
}
async function remoteRegister(nom, email, password, specialite) {
  if (!nom) return authError('Indiquez le nom de votre atelier.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return authError('Indiquez un email valide.');
  if (password.length < 8) return authError('Mot de passe : 8 caractères minimum.');
  try {
    const r = await apiCall('auth.php?action=register', { method: 'POST',
      body: { nom, email, password, specialite, site_web: '' } });
    await enterRemoteSession(r.user, { onboarding: true });
  } catch (e) { authError(e.message); }
}
async function detectBackend() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch('api/health.php', { credentials: 'same-origin', signal: ctrl.signal });
    clearTimeout(t);
    const data = await res.json().catch(() => ({}));
    BACKEND.on = res.ok && data.ok === true;
  } catch { BACKEND.on = false; }
  if (!BACKEND.on) return;
  // Mode backend : masquer la démo, admin par email+mot de passe.
  $('btn-seed-demo')?.classList.add('hidden');
  $('btn-landing-demo')?.classList.add('hidden');
  $('wrap-admin-email')?.classList.remove('hidden');
  $('label-admin-pin').textContent = 'Mot de passe administrateur';
  $('admin-hint').textContent = 'Connexion administrateur du serveur.';
  try {
    const me = await apiCall('auth.php?action=me');
    if (me.user) { cacheRemoteUser(me.user); await refreshRemoteCache(); }
    else Session.clear();
  } catch { /* session absente */ }
}


// ===== v6 premium : révélations au scroll + compteurs animés =====
(function premiumFx(){
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealEls = document.querySelectorAll('.reveal');
  const counters = document.querySelectorAll('[data-count]');
  function animateCount(el){
    const target = Number(el.dataset.count||0);
    if(reduced || target===0){ el.textContent = target; return; }
    const t0 = performance.now(), dur = 1100;
    (function tick(now){
      const p = Math.min(1,(now-t0)/dur);
      el.textContent = Math.round(target*(1-Math.pow(1-p,3)));
      if(p<1) requestAnimationFrame(tick);
    })(t0);
  }
  if(!('IntersectionObserver' in window) || reduced){
    revealEls.forEach(el=>el.classList.add('visible'));
    counters.forEach(animateCount);
    return;
  }
  const io = new IntersectionObserver(entries=>{
    for(const e of entries){
      if(e.isIntersecting){
        e.target.classList.add('visible');
        e.target.querySelectorAll?.('[data-count]').forEach(animateCount);
        io.unobserve(e.target);
      }
    }
  },{threshold:.12});
  revealEls.forEach(el=>io.observe(el));
})();
