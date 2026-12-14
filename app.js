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
const ADMIN_PIN_DEMO = '1234'; // démo uniquement — vraie auth côté serveur en production

// ---------- Couche données (localStorage) ----------
const DB = {
  K_ATELIERS: 'ateliermesures_ateliers_v2',
  K_FICHES: 'ateliermesures_fiches_v2',
  K_V1: 'ateliermesures_fiches_v1',
  read(key) { try { return JSON.parse(localStorage.getItem(key)) || [] } catch { return [] } },
  write(key, v) { localStorage.setItem(key, JSON.stringify(v)) },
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
let publicAtelier = null; // résolu localement si l'atelier existe sur cet appareil

// ---------- Navigation ----------
let currentView = 'auth';
function showView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  $('view-' + name).classList.add('active');
  document.querySelectorAll('#main-nav .navbtn').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  $('demo-banner').classList.toggle('hidden', isPublic || name === 'auth');
  if (name === 'dashboard') renderDashboard();
  if (name === 'admin') renderAdmin();
  if (name === 'parametres') renderSettings();
  window.scrollTo(0, 0);
}
function renderNav() {
  const s = Session.get(), nav = $('main-nav');
  if (isPublic || !s) { nav.innerHTML = ''; $('brand-sub').textContent = ''; return; }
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
  $('nav-logout').addEventListener('click', () => { Session.clear(); clearPhotos(); renderNav(); showView('auth'); });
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
  const a = DB.atelierByEmail(email);
  if (!a || a.passwordHash !== await hashPassword(pw))
    return authError('Email ou mot de passe incorrect. Pas encore de compte ? Créez votre atelier, ou lancez la démo.');
  if (a.statut === 'suspendu') return authError('Ce compte atelier est suspendu. Contactez l\'administrateur.');
  Session.set({ role: 'atelier', atelierId: a.id }); renderNav(); showView('dashboard');
});
$('btn-register').addEventListener('click', async () => {
  const nom = $('reg-nom').value.trim(), email = $('reg-email').value.trim().toLowerCase(), pw = $('reg-password').value;
  if (!nom) return authError('Indiquez le nom de votre atelier.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return authError('Indiquez un email valide.');
  if (pw.length < 6) return authError('Mot de passe : 6 caractères minimum.');
  if (DB.atelierByEmail(email)) return authError('Un compte existe déjà avec cet email sur cet appareil. Connectez-vous.');
  const a = await makeAtelier({ nom, email, password: pw, specialite: $('reg-specialite').value, plan: 'essai' });
  const all = DB.ateliers(); all.push(a); DB.saveAteliers(all);
  Session.set({ role: 'atelier', atelierId: a.id }); renderNav(); showView('dashboard');
});
$('btn-admin-login').addEventListener('click', () => {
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
    <span class="badge ${f.statut}">${f.statut === 'validee' ? '✓ Validée' : 'À valider'}</span>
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
  $('stat-validees').textContent = fiches.filter(f => f.statut === 'validee').length;
  $('stat-attente').textContent = fiches.filter(f => f.statut !== 'validee').length;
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
  const list = fiches.filter(f => (!q || (f.nom + ' ' + f.piece).toLowerCase().includes(q)) && (!st || f.statut === st));
  $('empty-state').style.display = fiches.length ? 'none' : 'block';
  $('liste-fiches').innerHTML = list.map(f => ficheCard(f)).join('');
  bindCards($('liste-fiches'));
}
$('search').addEventListener('input', renderDashboard);
$('filter-statut').addEventListener('change', renderDashboard);
$('btn-export-csv').addEventListener('click', () => { const a = currentAtelier(); if (a) exportCsv(DB.fichesAtelier(a.id), 'ateliermesures-mes-fiches.csv') });
$('btn-copy-link').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('share-link').value); $('copy-feedback').textContent = 'Lien copié.'; }
  catch { $('share-link').select(); document.execCommand('copy'); $('copy-feedback').textContent = 'Lien copié.'; }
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
$('btn-save-settings').addEventListener('click', () => {
  const a = currentAtelier(); if (!a) return;
  const mesures = [...document.querySelectorAll('#set-mesures input:checked')].map(i => i.value);
  if (!mesures.length) return alert('Gardez au moins une mesure.');
  const all = DB.ateliers(); const x = all.find(y => y.id === a.id);
  x.nom = $('set-nom').value.trim() || x.nom;
  x.specialite = $('set-specialite').value;
  x.settings = { aisanceDefaut: $('set-aisance').value, mesures };
  DB.saveAteliers(all); renderNav();
  $('settings-feedback').textContent = 'Paramètres enregistrés.';
});

// ---------- Admin ----------
function renderAdmin() {
  const ateliers = DB.ateliers(), fiches = DB.fiches();
  $('adm-ateliers').textContent = ateliers.length;
  $('adm-fiches').textContent = fiches.length;
  $('adm-mois').textContent = fiches.filter(thisMonth).length;
  $('adm-validation').textContent = fiches.length ? Math.round(fiches.filter(f => f.statut === 'validee').length / fiches.length * 100) + '%' : '—';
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
  document.querySelectorAll('[data-toggle-atelier]').forEach(b => b.addEventListener('click', () => {
    const all = DB.ateliers(); const x = all.find(y => y.id === b.dataset.toggleAtelier);
    x.statut = x.statut === 'actif' ? 'suspendu' : 'actif'; DB.saveAteliers(all); renderAdmin();
  }));
  const sel = $('adm-filter-atelier'), cur = sel.value;
  sel.innerHTML = '<option value="">Tous les ateliers</option>' + ateliers.map(a => `<option value="${a.id}">${escapeHtml(a.nom)}</option>`).join('');
  sel.value = cur;
  renderAdminFiches();
}
function renderAdminFiches() {
  const q = $('adm-search').value.toLowerCase(), at = $('adm-filter-atelier').value, st = $('adm-filter-statut').value;
  const list = DB.fiches().filter(f => (!q || (f.nom + ' ' + f.piece).toLowerCase().includes(q))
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
    <h2>${escapeHtml(f.nom)} <span class="badge ${f.statut}">${f.statut === 'validee' ? '✓ Validée' : 'À valider'}</span></h2>
    <div class="detail-grid">
      <div><strong>Atelier :</strong> ${escapeHtml(atelier?.nom || '—')}</div>
      <div><strong>Origine :</strong> ${f.origine === 'cliente' ? 'Lien cliente' : 'Saisie atelier'}</div>
      <div><strong>Pièce :</strong> ${escapeHtml(f.piece)}</div><div><strong>Coupe :</strong> ${escapeHtml(f.coupe)}</div>
      <div><strong>Taille :</strong> ${f.taille} cm</div><div><strong>Poids :</strong> ${f.poids ? f.poids + ' kg' : '—'}</div>
      <div><strong>Téléphone :</strong> ${escapeHtml(f.tel || '—')}</div>
      <div><strong>Date :</strong> ${new Date(f.date).toLocaleString('fr-FR')}</div>
    </div>
    ${f.notes ? `<p class="hint"><strong>Notes :</strong> ${escapeHtml(f.notes)}</p>` : ''}
    <p class="hint">Aucune photo n'est attachée à cette fiche : seules les mesures ci-dessous ont été conservées.</p>
    <table><thead><tr><th>Mesure</th><th>Valeur (cm)</th><th>Confiance</th><th>Source</th></tr></thead>
    <tbody>${f.mesures.map(m => `<tr><td>${escapeHtml(m.label)}</td><td><strong>${m.valeur ?? '—'}</strong></td>
      <td><span class="conf ${m.confiance}">${m.confiance}</span></td><td>${escapeHtml(m.source)}</td></tr>`).join('')}</tbody></table>
    <div class="row">
      ${f.statut !== 'validee' ? '<button class="btn primary" id="d-validate">Valider la fiche ✓</button>' : ''}
      <button class="btn" id="d-print">Imprimer / PDF</button>
      <button class="btn" id="d-json">Exporter JSON</button>
      <button class="btn" id="d-csv">Exporter CSV</button>
      <button class="btn ghost" id="d-delete">Supprimer</button>
    </div>`;
  showView('detail');
  $('d-print').addEventListener('click', () => window.print());
  $('d-json').addEventListener('click', () => download(new Blob([JSON.stringify(f, null, 2)], { type: 'application/json' }), `fiche-${f.nom.replace(/\s+/g, '-')}.json`));
  $('d-csv').addEventListener('click', () => exportCsv([f], `fiche-${f.nom.replace(/\s+/g, '-')}.csv`));
  $('d-delete').addEventListener('click', () => { if (confirm('Supprimer cette fiche ?')) { DB.deleteFiche(id); showView(detailReturn); } });
  const v = $('d-validate'); if (v) v.addEventListener('click', () => { DB.updateFiche(id, { statut: 'validee' }); showDetail(id); });
}
$('btn-back-dashboard').addEventListener('click', () => showView(detailReturn));

// ---------- Flux prise de mesures (atelier ou cliente) ----------
const state = { face: null, profil: null, mesures: null };
let flowMode = 'atelier'; // 'atelier' | 'public'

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
  if (!pub) {
    const a = currentAtelier();
    if (a && planAtteint(a)) {
      alert(`Limite du plan ${PLANS[a.plan].nom} atteinte (${PLANS[a.plan].limiteMois} fiches ce mois-ci). Passez à un plan supérieur pour continuer.`);
      showView('dashboard'); return;
    }
    if (a) $('f-coupe').value = a.settings?.aisanceDefaut || 'normal';
  }
  $('flow-title').textContent = pub ? 'Vos mesures' : 'Nouvelle prise de mesures';
  $('label-nom').textContent = pub ? 'Votre prénom *' : 'Nom de la cliente *';
  $('f-nom').placeholder = pub ? 'Ex. Sara' : 'Ex. Sara Benali';
  $('wrap-tel').classList.toggle('hidden', pub);
  $('wrap-coupe').classList.toggle('hidden', pub);
  $('wrap-notes').classList.toggle('hidden', pub);
  $('res-actions-atelier').classList.toggle('hidden', pub);
  $('res-actions-public').classList.toggle('hidden', !pub);
  $('btn-manuel').classList.toggle('hidden', pub);
  document.querySelectorAll('#table-mesures .col-tech').forEach(c => c.classList.toggle('hidden', pub));
  $('res-hint').innerHTML = pub
    ? 'Voici vos mesures. Vous pouvez corriger une valeur si vous la connaissez déjà. L\'atelier les vérifiera avant de couper le tissu.'
    : 'Valeurs calculées depuis les photos, modifiables. Vérifiez les mesures critiques avant découpe. Confiance : <span class="conf haute">haute</span> <span class="conf moyenne">moyenne</span> <span class="conf basse">à confirmer</span>';
  $('panel-envoi').classList.add('hidden');
  clearPhotos(); state.mesures = null;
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
  if (!$('f-nom').value.trim()) return alert(flowMode === 'public' ? 'Indiquez votre prénom.' : 'Indiquez le nom de la cliente.');
  const t = +$('f-taille').value;
  if (!t || t < 120 || t > 220) return alert('Indiquez une taille en cm (120–220). Elle sert d\'échelle pour tous les calculs.');
  setStep(2);
});
$('btn-back-cliente').addEventListener('click', () => setStep(1));
$('btn-back-photos').addEventListener('click', () => setStep(2));
$('btn-back-photos-public').addEventListener('click', () => setStep(2));
$('btn-public-start').addEventListener('click', () => startFlow('public'));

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
  clearPhotos(); state.mesures = null; setStep(1);
}
function saveCurrent(statut) {
  const a = currentAtelier(); if (!a) return;
  const fiche = buildFiche(statut, a.id, 'atelier');
  DB.addFiche(fiche);
  resetFlowForm();
  showDetail(fiche.id);
}
$('btn-save').addEventListener('click', () => saveCurrent('a-valider'));
$('btn-save-validate').addEventListener('click', () => saveCurrent('validee'));

$('btn-send-public').addEventListener('click', () => {
  const atelierNom = publicNom || publicAtelier?.nom || 'votre atelier';
  const fiche = buildFiche('a-valider', publicAtelier?.id || ('externe-' + publicSlug), 'cliente');
  // Même appareil : la fiche est rattachée à l'atelier local si celui-ci existe ici.
  // Depuis le téléphone de la cliente, sans backend, elle ne peut pas remonter
  // automatiquement : le récapitulatif partageable ci-dessous fait la transmission.
  if (publicAtelier) DB.addFiche(fiche);
  const lignes = fiche.mesures.filter(m => m.valeur != null).map(m => `- ${m.label} : ${m.valeur} cm`).join('\n');
  const recap = `Bonjour ${atelierNom}, voici mes mesures prises avec AtelierMesures.\n\n`
    + `Prénom : ${fiche.nom}\nTaille : ${fiche.taille} cm${fiche.poids ? `\nPoids : ${fiche.poids} kg` : ''}\nPièce : ${fiche.piece}\n\n${lignes}\n\n`
    + `Mes photos n'ont pas été conservées : elles ont servi au calcul sur mon téléphone et ont été effacées. Merci de vérifier ces mesures avant découpe.`;
  $('recap-text').value = recap;
  $('btn-recap-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(recap);
  $('recap-feedback').textContent = '';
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
  renderNav();
  const s = Session.get();
  if (s?.role === 'admin') showView('admin');
  else if (s?.role === 'atelier' && currentAtelier()) showView('dashboard');
  else showView('auth');
})();

// ---------- Capture caméra live guidée ----------
const live={side:'face',stream:null,landmarker:null,raf:null,stableSince:0,counting:false,lastTs:0};
const video=$('live-video'), overlay=$('live-overlay');

function setLiveSide(side){
  live.side=side; live.stableSince=0;
  $('live-title').textContent = side==='face' ? 'Étape photo 1/2 — De face' : 'Étape photo 2/2 — De profil';
  $('tab-face').className='btn'+(side==='face'?' primary':'');
  $('tab-profil').className='btn'+(side==='profil'?' primary':'');
  $('live-status').textContent = side==='face'
    ? 'Face à la caméra, bras légèrement décollés du buste. Capture automatique quand tout est vert.'
    : 'Tournez-vous de profil, bras le long du corps légèrement décollé. Capture automatique quand tout est vert.';
}
$('tab-face').addEventListener('click',()=>setLiveSide('face'));
$('tab-profil').addEventListener('click',()=>setLiveSide('profil'));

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
  initLiveLandmarker();
  liveLoop();
}
function stopCamera(){
  if(live.raf) cancelAnimationFrame(live.raf);
  cancelCountdown();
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
  const nose=lm[0],shL=lm[11],shR=lm[12],wrL=lm[15],wrR=lm[16],hipL=lm[23],hipR=lm[24],ankL=lm[27],ankR=lm[28];
  const vis=p=>(p.visibility??1)>0.5;
  const top=Math.min(nose.y,shL.y,shR.y)-0.09, bottom=Math.max(ankL.y,ankR.y);
  const heightFrac=bottom-top;
  checks.corps = vis(nose)&&vis(ankL)&&vis(ankR)&&top>0.01&&bottom<0.995;
  checks.distance = heightFrac>0.62&&heightFrac<0.94;
  const shoulderTilt=Math.abs(shL.y-shR.y);
  const armsAway = side==='face'
    ? Math.abs(wrL.x-hipL.x)>0.045&&Math.abs(wrR.x-hipR.x)>0.045
    : true;
  checks.posture = shoulderTilt<0.035&&armsAway;
  const shoulderWidth=Math.abs(shL.x-shR.x);
  checks.angle = side==='face' ? shoulderWidth>0.13 : shoulderWidth<0.085;
  return {checks,allOk:checks.corps&&checks.distance&&checks.posture&&checks.angle,lm};
}
function drawGuide(lm,allOk){
  const w=overlay.width=video.videoWidth||720, h=overlay.height=video.videoHeight||960;
  const ctx=overlay.getContext('2d'); ctx.clearRect(0,0,w,h);
  // Cadre silhouette cible
  ctx.strokeStyle=allOk?'#2ecc71':'rgba(255,210,63,.9)'; ctx.lineWidth=Math.max(3,w*0.006);
  ctx.setLineDash([18,12]);
  const cx=w/2, top=h*0.04, bottom=h*0.97, halfW=w*0.30;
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
    const {checks,allOk}=evaluatePose(lm,live.side);
    if(allOk){ if(!live.stableSince) live.stableSince=now; }
    else live.stableSince=0;
    checks.stable = live.stableSince && (now-live.stableSince>600);
    for(const [k,v] of Object.entries(checks)){
      const li=document.querySelector(`[data-check="${k}"]`);
      li.className=v?'ok':(lm?'ko':'');
    }
    drawGuide(lm,allOk&&checks.stable);
    if(checks.stable&&!live.counting) startCountdown();
    if(!allOk&&live.counting) cancelCountdown();
  }
  live.raf=requestAnimationFrame(liveLoop);
}
function startCountdown(){
  live.counting=true;
  const el=$('live-countdown'); el.classList.remove('hidden');
  let n=3; el.textContent=n;
  live.countTimer=setInterval(()=>{
    n--;
    if(n<=0){ clearInterval(live.countTimer); el.classList.add('hidden'); live.counting=false; capturePhoto(); }
    else el.textContent=n;
  },700);
}
function cancelCountdown(){
  clearInterval(live.countTimer); live.counting=false;
  $('live-countdown').classList.add('hidden');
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
  await registerPhoto(live.side,img);
  if(live.side==='face'){ setLiveSide('profil'); }
  else { stopCamera(); $('live-status').textContent='✓ Deux photos capturées. Vous pouvez calculer les mesures.'; }
}
$('input-upload').addEventListener('change',async e=>{
  const file=e.target.files[0]; if(!file) return;
  const img=await loadImage(file);
  await registerPhoto(live.side,img);
  if(live.side==='face') setLiveSide('profil');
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
// Largeur de silhouette (en fraction d'image) à une hauteur relative y, via le masque de segmentation.
function silhouetteWidth(mask,yFrac){
  if(!mask) return null;
  const y=Math.min(mask.height-1,Math.max(0,Math.round(yFrac*mask.height)));
  let min=1,max=0,found=false;
  for(let x=0;x<mask.width;x++){ if(mask.data[y*mask.width+x]>0){found=true;min=Math.min(min,x/mask.width);max=Math.max(max,x/mask.width);} }
  return found? max-min : null;
}
function computeMesures(){
  const tailleCm=+$('f-taille').value, poids=+$('f-poids').value||null;
  const F=state.face.landmarks, P=state.profil.landmarks;
  // Échelle : hauteur nez→chevilles ≈ 93,5 % de la stature (ratio anthropométrique moyen).
  const topY=Math.min(F[0].y, F[7]?.y??F[0].y), ankleY=(F[27].y+F[28].y)/2;
  const bodyFrac=Math.max(.3,ankleY-topY);
  const cmPerFrac=(tailleCm*0.935)/bodyFrac; // cm par fraction de hauteur d'image
  const aspect=state.face.img.naturalWidth/state.face.img.naturalHeight;
  const dCm=(a,b)=>dist({x:a.x*aspect,y:a.y},{x:b.x*aspect,y:b.y})*cmPerFrac;
  const round=v=>Math.round(v*10)/10;
  const m=(label,valeur,confiance,source)=>({label,valeur:valeur?round(valeur):null,confiance,source});

  const shoulderMid=mid(F[11],F[12]), hipMid=mid(F[23],F[24]);
  // Largeurs/profondeurs de silhouette aux niveaux poitrine, taille, hanches.
  const levels={
    poitrine:{y:shoulderMid.y+(hipMid.y-shoulderMid.y)*0.28},
    taille:{y:shoulderMid.y+(hipMid.y-shoulderMid.y)*0.62},
    hanches:{y:hipMid.y}
  };
  const circ=(lvl,fallbackRatio)=>{
    const wF=silhouetteWidth(state.face.mask,levels[lvl].y);
    const wP=silhouetteWidth(state.profil.mask,levels[lvl].y);
    if(wF&&wP) return {v:ellipseCirc(wF*aspect*cmPerFrac,wP*aspect*cmPerFrac),conf:'moyenne',src:'photo face+profil'};
    // Repli niveau 2 : ratio anthropométrique moyen rapporté à la stature, ajusté par l'IMC si poids connu.
    let ratio=fallbackRatio;
    if(poids){const imc=poids/Math.pow(tailleCm/100,2); ratio*=Math.max(.82,Math.min(1.35,0.72+imc*0.013));}
    return {v:tailleCm*ratio,conf:'basse',src:'estimation morphologique'};
  };
  const poitrine=circ('poitrine',0.545), tailleM=circ('taille',0.455), hanches=circ('hanches',0.585);
  const coupeVal=flowMode==='public'?(publicAtelier?.settings?.aisanceDefaut||'normal'):$('f-coupe').value;
  const coupeFactor={'ajuste':0,'normal':2,'fluide':5,'tres-ample':9}[coupeVal]??2;

  const toutes=[
    m('Tour de poitrine',poitrine.v,poitrine.conf,poitrine.src),
    m('Tour de taille',tailleM.v,tailleM.conf,tailleM.src),
    m('Tour de hanches',hanches.v,hanches.conf,hanches.src),
    m('Largeur d\'épaules',dCm(F[11],F[12])*1.06,'haute','points du corps'),
    m('Longueur de manche',(dCm(F[11],F[13])+dCm(F[13],F[15])+dCm(F[12],F[14])+dCm(F[14],F[16]))/2,'haute','points du corps'),
    m('Longueur dos',dCm(shoulderMid,hipMid)*0.92,'moyenne','points du corps'),
    m('Entrejambe',(dCm(F[23],F[25])+dCm(F[25],F[27])+dCm(F[24],F[26])+dCm(F[26],F[28]))/2*0.94,'haute','points du corps'),
    m('Tour de cou',tailleCm*0.205,'basse','estimation'),
    m('Tour de bras',poitrine.v*0.31,'basse','estimation'),
    m('Aisance de coupe conseillée (cm à ajouter)',coupeFactor,'haute','préférence cliente'),
    m('Hauteur totale',tailleCm,'haute','déclarée')
  ];
  // Ne garder que les mesures demandées par l'atelier (+ aisance et hauteur).
  const demandees=(flowMode==='public'?publicAtelier:currentAtelier())?.settings?.mesures;
  return demandees? toutes.filter(x=>demandees.includes(x.label)||x.label.startsWith('Aisance')||x.label==='Hauteur totale') : toutes;
}

$('btn-analyser').addEventListener('click',()=>{
  try{ state.mesures=computeMesures(); showResultats(); }
  catch(e){ console.error(e); alert('Calcul impossible avec ces photos. Reprenez-les ou passez en saisie manuelle.'); }
});
$('btn-manuel').addEventListener('click',()=>{
  const tailleCm=+$('f-taille').value;
  const labels=(currentAtelier()?.settings?.mesures?.length?currentAtelier().settings.mesures:MESURES_DISPONIBLES);
  state.mesures=labels.map(l=>({label:l,valeur:null,confiance:'basse',source:'saisie manuelle'}));
  state.mesures.push({label:'Hauteur totale',valeur:tailleCm,confiance:'haute',source:'déclarée'});
  showResultats();
});

function showResultats(){
  $('res-title').innerHTML=(flowMode==='public'?'Vos mesures — ':'Fiche mesures — ')+escapeHtml($('f-nom').value);
  document.querySelector('#table-mesures tbody').innerHTML=state.mesures.map((m,i)=>`
    <tr><td>${escapeHtml(m.label)}</td>
    <td><input type="number" step="0.1" data-i="${i}" value="${m.valeur??''}" placeholder="—"></td>
    <td class="col-tech ${flowMode==='public'?'hidden':''}"><span class="conf ${m.confiance}">${m.confiance}</span></td>
    <td class="col-tech ${flowMode==='public'?'hidden':''}">${escapeHtml(m.source)}</td></tr>`).join('');
  setStep(3);
}

