// The website shown on the monitor: product list, rate enquiry and section links.
{
const $=id=>document.getElementById(id);
const PRODUCTS=[
  {id:'m-sand',en:'M-Sand',ml:'എം-സാൻഡ്',use:'Manufactured sand for plastering, masonry and concrete work.',look:'grey sand with visible grains'},
  {id:'p-sand',en:'P-Sand',ml:'പി-സാൻഡ്',use:'Plastering sand for smooth wall finishes.',look:'fine pale sand'},
  {id:'dust',en:'Dust',ml:'ഡസ്റ്റ്',use:'Stone dust for filling, compaction, road base and block making.',look:'pale powdery stone dust'},
  {id:'chips',en:'Chips',ml:'ചിപ്സ്',use:'Fine crushed stone for flooring, drainage and landscaping.',look:'small angular stone chips'},
  {id:'metal',en:'¾ inch Metal',ml:'മുക്കാലിഞ്ച് മെറ്റൽ',use:'Crushed granite for RCC, foundations and heavy-duty concrete.',look:'angular crushed granite'},
  {id:'gsb',en:'GSB',ml:'ഗ്രാനുലാർ സബ് ബേസ്',use:'Granular sub base for road construction, paving base and compaction.',look:'mixed stones packed in fines'}];
window.PRODUCTS=PRODUCTS;
const UNITS=['cubic feet','tonnes','loads'];
let state={pick:{'m-sand':{n:'',u:UNITS[0]}},place:'',who:'',auto:true}; // auto: M-Sand is only a suggestion until the visitor chooses something

$('grades').innerHTML=PRODUCTS.map(p=>`<li><img src="img/grade-${p.id}.jpg" alt="${p.en}: ${p.look}" width="480" height="480"><h3>${p.en}</h3><span class="ml" lang="ml">${p.ml}</span><p>${p.use}</p><button type="button" data-ask="${p.id}" aria-label="Ask for the ${p.en} rate">Ask for the rate</button></li>`).join('');
$('pick').innerHTML=PRODUCTS.map(p=>`<button type="button" data-p="${p.id}">${p.en}</button>`).join('');

function message(){
  const L=PRODUCTS.filter(p=>state.pick[p.id]).map(p=>{const s=state.pick[p.id];return '- '+p.en+(s.n?`: ${s.n} ${s.u}`:'')});
  let t='Hello Charuvila Metal Crusher, please send me today’s rate'+(L.length?' for:\n'+L.join('\n'):'.');
  if(state.place.trim())t+='\nDelivery to: '+state.place.trim();
  if(state.who.trim())t+='\nName: '+state.who.trim();
  return t;
}
function sync(){const t=message();$('text').textContent=t;$('send').href='https://wa.me/918075809938?text='+encodeURIComponent(t)}
function rows(){
  for(const b of $('pick').children)b.setAttribute('aria-pressed',!!state.pick[b.dataset.p]);
  $('rows').innerHTML=PRODUCTS.filter(p=>state.pick[p.id]).map(p=>`<div><b>${p.en}</b><input id="n-${p.id}" data-n="${p.id}" type="number" min="0" inputmode="decimal" placeholder="Quantity" aria-label="${p.en} quantity"><select id="u-${p.id}" data-u="${p.id}" aria-label="${p.en} unit">${UNITS.map(u=>`<option>${u}</option>`).join('')}</select></div>`).join('');
  for(const i of $('rows').querySelectorAll('[data-n]'))i.value=state.pick[i.dataset.n].n;
  for(const i of $('rows').querySelectorAll('[data-u]'))i.value=state.pick[i.dataset.u].u;
  sync();
}
$('pick').onclick=e=>{const id=e.target.dataset.p;if(!id)return;state.auto=false;if(state.pick[id])delete state.pick[id];else state.pick[id]={n:'',u:UNITS[0]};rows()};
$('rows').oninput=e=>{state.auto=false;const d=e.target.dataset;if(d.n)state.pick[d.n].n=e.target.value;if(d.u)state.pick[d.u].u=e.target.value;sync()};
$('place').oninput=e=>{state.place=e.target.value;sync()};
$('who').oninput=e=>{state.who=e.target.value;sync()};
$('grades').onclick=e=>{const id=e.target.dataset.ask;if(!id)return;window.askFor(id);window.goTo('enquiry')};
window.askFor=id=>{if(state.auto){state.pick={};state.auto=false}state.pick[id]??={n:'',u:UNITS[0]};rows()};
$('copy').onclick=async()=>{let ok=true;try{await navigator.clipboard.writeText(message())}catch{ok=false}
  $('copy').textContent=ok?'Copied':'Select the text above to copy it';setTimeout(()=>$('copy').textContent='Copy message',2200)};

// Section links scroll the site, not the browser window.
const sc=$('scroll'),calm=matchMedia('(prefers-reduced-motion:reduce)');
window.goTo=(id,now)=>{const el=$(id);if(!el)return;const y=id==='home'?0:el.offsetTop-sc.querySelector('.top').offsetHeight+1;sc.scrollTo({top:y,behavior:now||calm.matches?'auto':'smooth'})};
$('site').addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();window.goTo(a.getAttribute('href').slice(1))}});

// Keep a half-written enquiry when a new version of the page arrives.
const start=d=>{if(d&&d.pick)state=d;$('place').value=state.place;$('who').value=state.who;rows()};
window.claude?.hot?.snapshot?.(()=>state);
start();window.claude?.hot?.ready?.(d=>d&&d.pick&&start(d));
}
