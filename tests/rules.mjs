// Prüft firestore.rules gegen den lokalen Emulator:
//   npx firebase-tools emulators:exec --only firestore,auth "node tests/rules.mjs"
// Mit --demo werden danach Demodaten geladen (Gruppenpasswort "test-test-test", Admin "admin").
const P='running-587cf', A='http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', B=`http://localhost:8080/v1/projects/${P}/databases/(default)/documents`
const user=async()=>{const j=await(await fetch(A,{method:'POST',headers:{'content-type':'application/json'},body:'{"returnSecureToken":true}'})).json();return{t:j.idToken,uid:j.localId}}
const val=v=>typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(val)}}:typeof v==='object'?{mapValue:{fields:f(v)}}:Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}
const f=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,val(v)]))
const H=u=>({'content-type':'application/json',...(u&&{authorization:'Bearer '+(u.t??u)})})
const write=async(u,path,o,{stamp=true,mask}={})=>(await fetch(B+':commit',{method:'POST',headers:H(u),body:JSON.stringify({writes:[{update:{name:`projects/${P}/databases/(default)/documents/${path}`,fields:f(o)},...(mask&&{updateMask:{fieldPaths:mask}}),...(stamp&&{updateTransforms:[{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'}]})}]})})).status
const get=async(u,p)=>(await fetch(B+'/'+p,{headers:H(u)})).status
let bad=0;const ok=(n,a,e)=>{if(a!==e)bad++;console.log(a===e?'ok  ':'FAIL',n,a)}
await fetch(`http://localhost:8080/emulator/v1/projects/${P}/databases/(default)/documents`,{method:'DELETE'})
const n={stamp:false}, G='test-test-test'
const secrets=()=>write('owner','config/access',{group:G,admin:'admin'},n)
await secrets()
const a=await user(), x=await user()
ok('ohne Gruppe lesen',await get(x,'runs'),403)
ok('ohne Gruppe schreiben',await write(x,'people/x',{name:'X',emoji:''},n),403)
ok('falsches Gruppenpasswort',await write(x,'members/'+x.uid,{password:'nope'},n),403)
ok('fremder Gruppen-Eintrag',await write(x,'members/other',{password:G},n),403)
ok('Admin ohne Gruppe',await write(x,'admins/'+x.uid,{password:'admin'},n),403)
ok('Passwörter lesen ohne Gruppe',await get(x,'config/access'),403)
ok('Gruppenpasswort',await write(a,'members/'+a.uid,{password:G},n),200)
ok('eigenen Eintrag auslesen',await get(a,'members/'+a.uid),403)
ok('Passwörter lesen ohne Admin',await get(a,'config/access'),403)
ok('Passwörter ändern ohne Admin',await write(a,'config/access',{group:'xxxxxxxxxxxxxx',admin:'xxxx'},n),403)
ok('ohne Anmeldung lesen',await get(null,'runs'),403)
ok('mit Gruppe lesen',await get(a,'runs'),200)
ok('Person anlegen',await write(a,'people/anna',{name:'Anna',emoji:''},n),200)
ok('Person ohne Namen',await write(a,'people/x',{name:'',emoji:''},n),403)
ok('Emoji ändern',await write(a,'people/anna',{emoji:'🦊'},{...n,mask:['emoji']}),200)
ok('umbenennen ohne Admin',await write(a,'people/anna',{name:'B'},{...n,mask:['name']}),403)
const r={person:'anna',source:'manual',start:Date.now()-1e6,tz:60,dist:5000,dur:1500}
ok('Lauf anlegen',await write(a,'runs/r1',r),200)
ok('Lauf ohne Serverzeit',await write(a,'runs/r2',r,n),403)
ok('negative Distanz',await write(a,'runs/r2',{...r,dist:-5}),403)
ok('Zukunft',await write(a,'runs/r2',{...r,start:Date.now()+2e8}),403)
ok('unbekannte Person',await write(a,'runs/r2',{...r,person:'nobody'}),403)
ok('Lauf umhängen',await write(a,'runs/r1',{...r,person:'x'}),403)
ok('Applaus',await write(a,'runs/r1',{kudos:['x']},{mask:['kudos']}),200)
ok('hart löschen',(await fetch(B+'/runs/r1',{method:'DELETE',headers:H(a)})).status,403)
const dev={person:'anna',token:'t',prefs:{runs:true}}
ok('Push anmelden',await write(a,'devices/'+a.uid,dev,n),200)
ok('fremdes Push-Gerät',await write(a,'devices/other',dev,n),403)
ok('Push-Geräte auslesen',await get(a,'devices/'+a.uid),403)
ok('Versand-Kopie lesen',await get(a,'state/main'),403)
ok('Push ohne Gruppe',await write(x,'devices/'+x.uid,dev,n),403)
ok('Abzeichen ohne Admin',await write(a,'badges/b',{name:'x'},n),403)
ok('falsches Passwort',await write(a,'admins/'+a.uid,{password:'nope'},n),403)
ok('fremder Admin-Eintrag',await write(a,'admins/other',{password:'admin'},n),403)
ok('Admin-Passwort auslesen',await get(a,'admins/'+a.uid),403)
ok('richtiges Passwort',await write(a,'admins/'+a.uid,{password:'admin'},n),200)
ok('Abzeichen als Admin',await write(a,'badges/b',{name:'x'},n),200)
ok('umbenennen als Admin',await write(a,'people/anna',{name:'Anni'},{...n,mask:['name']}),200)
ok('Passwörter lesen als Admin',await get(a,'config/access'),200)
ok('zu kurzes Gruppenpasswort',await write(a,'config/access',{group:'kurz',admin:'admin'},n),403)
const b=await user(); await write(b,'members/'+b.uid,{password:G},n)
ok('zweites Gerät drin',await get(b,'runs'),200)
ok('Passwörter ändern als Admin',await write(a,'config/access',{group:'neu-neu-neu-neu',admin:'admin'},n),200)
ok('altes Gerät ausgesperrt',await get(b,'runs'),403)
ok('altes Admin-Gerät ausgesperrt',await write(a,'badges/b',{name:'y'},n),403)
ok('mit neuem Passwort wieder drin',await write(b,'members/'+b.uid,{password:'neu-neu-neu-neu'},n)===200&&await get(b,'runs'),200)
console.log(bad?bad+' FEHLER':'alle Regeln ok'); if(bad)process.exit(1)
if(!process.argv.includes('--demo'))process.exit(0)
// Demodaten
await fetch(`http://localhost:8080/emulator/v1/projects/${P}/databases/(default)/documents`,{method:'DELETE'})
await secrets()
const ppl=[['anna','Anna','🦊',5.2,5],['ben','Ben','',8.5,3],['cem','Cem','🐢',4,6],['dora','Dora-Maximiliane von Hohenstein','',12,2]];let k=7;const rnd=()=>(k=(k*16807)%2147483647)/2147483647
const jobs=[]
for(const[id,name,emoji,km,every]of ppl){jobs.push(write('owner','people/'+id,{name,emoji},n))
 for(let d=80;d>0;d--)if(rnd()<1/every*1.6){const dist=Math.round(km*1000*(.6+rnd()));jobs.push(write('owner',`runs/${id}${d}`,{person:id,source:'manual',start:Date.now()-d*864e5-Math.floor(rnd()*3e7),tz:60,dist,dur:Math.round(dist*(.3+rnd()*.08)),...(rnd()<.3&&{elev:Math.round(rnd()*400)}),...(rnd()<.2&&{note:'Schöne Runde am Fluss, aber ganz schön windig auf dem Rückweg.'}),...(rnd()<.3&&{kudos:['ben']})}))}}
await Promise.all(jobs);console.log(jobs.length,'Demodokumente')
