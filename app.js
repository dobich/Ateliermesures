// AtelierMesures — niveau 1+2 : pose + silhouette + géométrie + ratios anthropométriques.
// Tout le calcul se fait dans le navigateur. Aucune photo n'est envoyée à un serveur.

const $ = id => document.getElementById(id);
const LS_KEY = 'ateliermesures_fiches_v1';

// ---------- Navigation ----------
function showView(name){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  $('view-'+name).classList.add('active');
  document.querySelectorAll('.navbtn').forEach(b=>b.classList.toggle('active', b.dataset.view===name));
  if(name==='dashboard') renderDashboard();
  window.scrollTo(0,0);
}
document.querySelectorAll('.navbtn').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));
$('btn-back-dashboard').addEventListener('click',()=>showView('dashboard'));

// ---------- Stockage local ----------
const loadFiches = () => { try{ return JSON.parse(localStorage.getItem(LS_KEY))||[] }catch{ return [] } };
const saveFiches = f => localStorage.setItem(LS_KEY, JSON.stringify(f));

// ---------- Dashboard ----------
function renderDashboard(){
  const fiches = loadFiches();
  const now = new Date();
  $('stat-total').textContent = fiches.length;
  $('stat-validees').textContent = fiches.filter(f=>f.statut==='validee').length;
  $('stat-attente').textContent = fiches.filter(f=>f.statut!=='validee').length;
  $('stat-mois').textContent = fiches.filter(f=>{const d=new Date(f.date);return d.getMonth()===now.getMonth()&&d.getFullYear()===now.getFullYear()}).length;
  const q = $('search').value.toLowerCase(), st = $('filter-statut').value;
  const list = fiches.filter(f=>(!q||(f.nom+' '+f.piece).toLowerCase().includes(q))&&(!st||f.statut===st));
  $('empty-state').style.display = fiches.length? 'none':'block';
  $('liste-fiches').innerHTML = list.map(f=>`
    <div class="card" data-id="${f.id}">
      <h3>${escapeHtml(f.nom)}</h3>
      <div class="meta">${escapeHtml(f.piece)} · coupe ${escapeHtml(f.coupe)}<br>
      Taille ${f.taille} cm${f.poids? ' · '+f.poids+' kg':''}<br>
      ${new Date(f.date).toLocaleDateString('fr-FR')} · ${f.mesures.filter(m=>m.valeur).length} mesures</div>
      <span class="badge ${f.statut}">${f.statut==='validee'?'✓ Validée':'À valider'}</span>
    </div>`).join('');
  document.querySelectorAll('.card').forEach(c=>c.addEventListener('click',()=>showDetail(c.dataset.id)));
}
$('search').addEventListener('input',renderDashboard);
$('filter-statut').addEventListener('change',renderDashboard);

function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

$('btn-export-csv').addEventListener('click',()=>{
  const fiches=loadFiches(); if(!fiches.length) return alert('Aucune fiche à exporter.');
  const labels=[...new Set(fiches.flatMap(f=>f.mesures.map(m=>m.label)))];
  const rows=[['Nom','Téléphone','Pièce','Coupe','Taille','Poids','Statut','Date',...labels].join(';')];
  for(const f of fiches){
    const map=Object.fromEntries(f.mesures.map(m=>[m.label,m.valeur??'']));
    rows.push([f.nom,f.tel,f.piece,f.coupe,f.taille,f.poids??'',f.statut,new Date(f.date).toLocaleDateString('fr-FR'),
      ...labels.map(l=>map[l]??'')].map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';'));
  }
  download(new Blob(['\ufeff'+rows.join('\n')],{type:'text/csv'}),'ateliermesures-fiches.csv');
});
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href)}

$('btn-demo').addEventListener('click',()=>{
  const fiches=loadFiches();
  fiches.unshift(demoFiche()); saveFiches(fiches); renderDashboard();
});
function demoFiche(){
  const m=(label,valeur,confiance,source)=>({label,valeur,confiance,source});
  return {id:'demo-'+Date.now(),nom:'Sara Benali (démo)',tel:'06 12 34 56 78',taille:165,poids:62,
    piece:'Abaya',coupe:'fluide',notes:'Longueur cheville, tissu crêpe noir.',statut:'a-valider',
    date:new Date().toISOString(),mesures:[
      m('Tour de poitrine',94,'moyenne','photo face+profil'),m('Tour de taille',76,'moyenne','photo face+profil'),
      m('Tour de hanches',101,'moyenne','photo face+profil'),m('Largeur d\'épaules',39,'haute','points du corps'),
      m('Longueur de manche',59,'haute','points du corps'),m('Longueur dos',41,'moyenne','points du corps'),
      m('Entrejambe',74,'haute','points du corps'),m('Tour de cou',34,'basse','estimation'),
      m('Tour de bras',29,'basse','estimation'),m('Hauteur totale',165,'haute','déclarée')]};
}

// ---------- Détail ----------
function showDetail(id){
  const f=loadFiches().find(x=>x.id===id); if(!f) return;
  $('detail-content').innerHTML=`
    <h2>${escapeHtml(f.nom)} <span class="badge ${f.statut}">${f.statut==='validee'?'✓ Validée':'À valider'}</span></h2>
    <div class="detail-grid">
      <div><strong>Pièce :</strong> ${escapeHtml(f.piece)}</div><div><strong>Coupe :</strong> ${escapeHtml(f.coupe)}</div>
      <div><strong>Taille :</strong> ${f.taille} cm</div><div><strong>Poids :</strong> ${f.poids?f.poids+' kg':'—'}</div>
      <div><strong>Téléphone :</strong> ${escapeHtml(f.tel||'—')}</div>
      <div><strong>Date :</strong> ${new Date(f.date).toLocaleString('fr-FR')}</div>
    </div>
    ${f.notes?`<p class="hint"><strong>Notes :</strong> ${escapeHtml(f.notes)}</p>`:''}
    <table><thead><tr><th>Mesure</th><th>Valeur (cm)</th><th>Confiance</th><th>Source</th></tr></thead>
    <tbody>${f.mesures.map(m=>`<tr><td>${escapeHtml(m.label)}</td><td><strong>${m.valeur??'—'}</strong></td>
      <td><span class="conf ${m.confiance}">${m.confiance}</span></td><td>${escapeHtml(m.source)}</td></tr>`).join('')}</tbody></table>
    <div class="row">
      ${f.statut!=='validee'?`<button class="btn primary" id="d-validate">Valider la fiche ✓</button>`:''}
      <button class="btn" id="d-print">Imprimer / PDF</button>
      <button class="btn" id="d-json">Exporter JSON</button>
      <button class="btn ghost" id="d-delete">Supprimer</button>
    </div>`;
  showView('detail');
  $('d-print').addEventListener('click',()=>window.print());
  $('d-json').addEventListener('click',()=>download(new Blob([JSON.stringify(f,null,2)],{type:'application/json'}),`fiche-${f.nom.replace(/\s+/g,'-')}.json`));
  $('d-delete').addEventListener('click',()=>{ if(confirm('Supprimer cette fiche ?')){ saveFiches(loadFiches().filter(x=>x.id!==id)); showView('dashboard'); }});
  const v=$('d-validate'); if(v) v.addEventListener('click',()=>{
    const fiches=loadFiches(); const x=fiches.find(y=>y.id===id); x.statut='validee'; saveFiches(fiches); showDetail(id);
  });
}

// ---------- Flux nouvelle mesure ----------
const state={face:null,profil:null,mesures:null};
function setStep(n){
  [1,2,3].forEach(i=>$('step'+i).classList.toggle('on',i===n));
  $('panel-cliente').classList.toggle('hidden',n!==1);
  $('panel-photos').classList.toggle('hidden',n!==2);
  $('panel-resultats').classList.toggle('hidden',n!==3);
}
$('btn-to-photos').addEventListener('click',()=>{
  if(!$('f-nom').value.trim()) return alert('Indiquez le nom de la cliente.');
  const t=+$('f-taille').value; if(!t||t<120||t>220) return alert('Indiquez une taille en cm (120–220). Elle sert d\'échelle pour tous les calculs.');
  setStep(2);
});
$('btn-back-cliente').addEventListener('click',()=>setStep(1));
$('btn-back-photos').addEventListener('click',()=>setStep(2));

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
  const coupeFactor={'ajuste':0,'normal':2,'fluide':5,'tres-ample':9}[$('f-coupe').value]??2;

  return [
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
}

$('btn-analyser').addEventListener('click',()=>{
  try{ state.mesures=computeMesures(); showResultats(); }
  catch(e){ console.error(e); alert('Calcul impossible avec ces photos. Reprenez-les ou passez en saisie manuelle.'); }
});
$('btn-manuel').addEventListener('click',()=>{
  const tailleCm=+$('f-taille').value;
  const labels=['Tour de poitrine','Tour de taille','Tour de hanches','Largeur d\'épaules','Longueur de manche','Longueur dos','Entrejambe','Tour de cou','Tour de bras'];
  state.mesures=labels.map(l=>({label:l,valeur:null,confiance:'basse',source:'saisie manuelle'}));
  state.mesures.push({label:'Hauteur totale',valeur:tailleCm,confiance:'haute',source:'déclarée'});
  showResultats();
});

function showResultats(){
  $('res-nom').textContent=$('f-nom').value;
  document.querySelector('#table-mesures tbody').innerHTML=state.mesures.map((m,i)=>`
    <tr><td>${escapeHtml(m.label)}</td>
    <td><input type="number" step="0.1" data-i="${i}" value="${m.valeur??''}" placeholder="—"></td>
    <td><span class="conf ${m.confiance}">${m.confiance}</span></td><td>${escapeHtml(m.source)}</td></tr>`).join('');
  setStep(3);
}
function collectMesures(){
  document.querySelectorAll('#table-mesures input').forEach(inp=>{
    const v=parseFloat(inp.value); state.mesures[+inp.dataset.i].valeur=isNaN(v)?null:v;
  });
  return state.mesures;
}
function saveCurrent(statut){
  const fiche={id:'f-'+Date.now(),nom:$('f-nom').value.trim(),tel:$('f-tel').value.trim(),
    taille:+$('f-taille').value,poids:+$('f-poids').value||null,piece:$('f-piece').value,
    coupe:$('f-coupe').value,notes:$('f-notes').value.trim(),statut,
    date:new Date().toISOString(),mesures:collectMesures()};
  const fiches=loadFiches(); fiches.unshift(fiche); saveFiches(fiches);
  // Réinitialiser le formulaire
  ['f-nom','f-tel','f-taille','f-poids','f-notes'].forEach(id=>$(id).value='');
  state.face=state.profil=state.mesures=null;
  $('btn-analyser').disabled=true; setStep(1);
  showDetail(fiche.id);
}
$('btn-save').addEventListener('click',()=>saveCurrent('a-valider'));
$('btn-save-validate').addEventListener('click',()=>saveCurrent('validee'));

renderDashboard();
