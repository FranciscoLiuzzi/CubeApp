// Cube app: all the behavior (math, state, screens, saving).
// Reads top to bottom: math -> state -> screens -> event listeners -> first render().

// ---------- MATH CORE ----------
function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}
function pAtLeast(N, S, n, k) {
  let missing = 0;
  for (let i = 0; i < k; i++) missing += comb(S, i) * comb(N - S, n - i) / comb(N, n);
  return 1 - missing;
}
function minSources(N, n, k, target) {
  for (let S = k; S <= N; S++) if (pAtLeast(N, S, n, k) >= target) return S;
  return N;
}
function distribute(slots, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (slots <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map(w => slots * w / total);
  const out = exact.map(Math.floor);
  let left = slots - out.reduce((a, b) => a + b, 0);
  exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out;
}

// ---------- STATE ----------
// Everything the screen shows comes from this one object.
const COLORS = [
  {id:"W", name:"White", basic:"Plains",   hex:"#a98a2e"},
  {id:"U", name:"Blue",  basic:"Island",   hex:"#3f78b0"},
  {id:"B", name:"Black", basic:"Swamp",    hex:"#6e5a7a"},
  {id:"R", name:"Red",   basic:"Mountain", hex:"#c0553f"},
  {id:"G", name:"Green", basic:"Forest",   hex:"#4a8556"},
];
// p = hardest card pips, t = cast by turn, l = land sources, r = rocks/dorks, w = total pips
const S = {deck:40, lands:17, nonbasic:4, target:90,
  W:{on:false,p:1,t:3,l:0,r:0,w:0}, U:{on:false,p:1,t:3,l:0,r:0,w:0},
  B:{on:false,p:1,t:3,l:0,r:0,w:0}, R:{on:false,p:1,t:3,l:0,r:0,w:0}, G:{on:false,p:1,t:3,l:0,r:0,w:0},
  view:"mana", menu:false, show:{Vintage:true, Modern:true},   // show = which cube types stats/history display
 
  cube:{phase:"setup", type:"Vintage", name:"", colors:[], opp:"", oppDeck:"", oppColors:[], matches:[]},
  history:[],
  openCube:null,
  edit:null,
  achievements:[], ach:null, backup:null,
  life:freshLife("", 20), lifeImg:{opp:"", me:""}, lifePanel:null};   // view = which screen is showing, menu = is the menu open

// ---------- CUBE MODE ----------
// phase: "setup" (choose colors) -> "match" (enter opponent, press Win/Loss) -> "after" (Next match / Finish cube)
const KEY = "cube-app-v1";
let saveFailed = false;
function save() { try { localStorage.setItem(KEY, JSON.stringify({cube: S.cube, history: S.history, life: S.life})); } catch (e) { saveFailed = true; } }
// Achievements (they can hold images) are saved separately, and only when they change.
function saveAch() { try { localStorage.setItem(KEY + "-ach", JSON.stringify(S.achievements)); saveFailed = false; } catch (e) { saveFailed = true; } }
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d) { S.cube = d.cube; S.history = d.history; if (d.life) S.life = d.life; } } catch (e) {}
  try { S.achievements = JSON.parse(localStorage.getItem(KEY + "-ach") || "[]"); } catch (e) {}
  try { S.lifeImg = {...S.lifeImg, ...JSON.parse(localStorage.getItem(KEY + "-life-img") || "{}")}; } catch (e) {}
}
// Saves made before Modern existed have no type: those were all Vintage.
const TYPES = ["Vintage", "Modern"];
function fixTypes() {
  S.history.forEach(h => { h.type = h.type || "Vintage"; });
  // Fill in any field a loaded/imported cube is missing, so the screens never meet "undefined".
  S.cube = {name: "", colors: [], opp: "", oppDeck: "", oppColors: [], matches: [], ...S.cube};
  S.cube.type = S.cube.type || "Vintage";
}
load(); fixTypes();

const esc = s => String(s).replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch]));
const dots = ids => `<span class="dots">${ids.map(id => `<span class="dot sm" style="--c:${COLORS.find(c => c.id === id).hex}">${icon(id, 20)}</span>`).join("")}</span>`;
const pickBtns = (attr, chosen) => COLORS.map(c =>
  `<button class="pick ${chosen.includes(c.id) ? "on" : ""}" style="--c:${c.hex}" ${attr}="${c.id}" aria-label="${c.name}">${icon(c.id, 34)}</button>`).join("");
function toggleIn(list, id) { const i = list.indexOf(id); if (i >= 0) list.splice(i, 1); else list.push(id); }

function cubeAct(act) {
  const c = S.cube;
  if (act === "start") { c.phase = "match"; c.matches = []; }
  if (act === "win" || act === "loss") {
    c.matches.push({opp: c.opp.trim() || "Unknown", oppDeck: c.oppDeck.trim(), oppColors: [...c.oppColors],
                    result: act === "win" ? "W" : "L", date: new Date().toISOString()});
    c.phase = "after";
  }
  if (act === "next") { c.opp = ""; c.oppDeck = ""; c.oppColors = []; c.phase = "match"; }
  if (act === "undo") {                      // take the last result back and edit it
    const m = c.matches.pop();
    c.opp = m.opp === "Unknown" ? "" : m.opp; c.oppDeck = m.oppDeck; c.oppColors = m.oppColors; c.phase = "match";
  }
  if (act === "finish") {                    // move this cube into history and start fresh
    S.history.push({name: c.name, type: c.type, colors: c.colors, matches: c.matches, date: new Date().toISOString()});
    S.cube = {phase:"setup", type: c.type, name:"", colors:[], opp:"", oppDeck:"", oppColors:[], matches:[]};
  }
}

// Text boxes save into the state as you type (no redraw, so the keyboard stays open).
document.addEventListener("input", e => {
  const f = e.target.dataset.field;
  if (e.target.dataset.edit && S.edit) S.edit[e.target.dataset.edit] = e.target.value;
  if (e.target.dataset.ach && S.ach) S.ach.draft[e.target.dataset.ach] = e.target.value;
  if (f) { S.cube[f] = e.target.value; save(); }
  if (f === "opp") { const b = $("lifebtn"); if (b) b.disabled = !e.target.value.trim(); }   // unlock the counter as soon as there is a name
});

function renderCube() {
  const c = S.cube;
  const wins = c.matches.filter(m => m.result === "W").length, losses = c.matches.length - wins;

  if (c.phase === "setup" && S.openCube !== null && S.history[S.openCube]) return cubeDetail(S.history[S.openCube], S.openCube);
  if (c.phase === "setup") {
    const pairs = S.history.map((h, i) => [h, i]).filter(([h]) => S.show[h.type]);   // keep the real index for opening
    const past = !S.history.length ? "" : typeFilter() + (!pairs.length ? `<div class="card small">No cubes of this type yet.</div>` : `<div class="card"><span class="lbl">Past cubes</span>${pairs.reverse().map(([h, i]) => {
      const w = h.matches.filter(m => m.result === "W").length;
      return `<button class="row open" data-open="${i}"><span>${esc(h.name || "Untitled")}<br>${dots(h.colors)} <span class="badge">${h.type}</span></span><b>${w}–${h.matches.length - w} ›</b></button>`;
    }).join("")}</div>`);
    return {
      html: `<div class="card"><span class="lbl">Which cube?</span><div class="seg">${TYPES.map(t => `<button class="${c.type === t ? "on" : ""}" data-ctype="${t}">${t}</button>`).join("")}</div></div>
        <div class="card"><span class="lbl">Your colors</span><div class="picks">${pickBtns("data-cc", c.colors)}</div></div>
        <div class="card"><span class="lbl">Deck name (optional)</span><input type="text" data-field="name" value="${esc(c.name)}" placeholder="e.g. Grixis Control"></div>` + past,
      bar: `<button class="primary" data-act="start" ${c.colors.length ? "" : "disabled"}>Start cube</button>`
    };
  }

  const head = `<div class="card"><b>${esc(c.name || "Untitled cube")}</b> ${dots(c.colors)} <span class="badge">${c.type}</span>
    <div class="small">Match ${c.matches.length + (c.phase === "match" ? 1 : 0)} · record ${wins}–${losses}</div></div>`;
  const list = c.matches.length ? `<div class="card"><span class="lbl">This cube</span>${c.matches.map(m =>
    `<div class="row"><span>${esc(m.opp)}<br><span class="small">${esc(m.oppDeck || "—")}</span> ${dots(m.oppColors)}</span><b>${m.result === "W" ? "Win" : "Loss"}</b></div>`).join("")}</div>` : "";

  if (c.phase === "match") {
    return {
      html: head + `<div class="card"><span class="lbl">Opponent</span><input type="text" data-field="opp" list="opps" value="${esc(c.opp)}" placeholder="Name"><datalist id="opps">${oppNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist>
        <span class="lbl" style="margin-top:12px">Their deck (optional)</span><input type="text" data-field="oppDeck" value="${esc(c.oppDeck)}" placeholder="e.g. Mono red aggro">
        <span class="lbl" style="margin-top:12px">Their colors</span><div class="picks">${pickBtns("data-oc", c.oppColors)}</div>
        <button class="primary" id="lifebtn" data-life="start" style="margin-top:14px" ${c.opp.trim() ? "" : "disabled"}>Open life counter</button></div>` + list,
      bar: `<div class="two"><button class="big-btn win" data-act="win">Win</button><button class="big-btn loss" data-act="loss">Loss</button></div>`
    };
  }

  const last = c.matches[c.matches.length - 1];
  return {
    html: head + list,
    bar: `<div class="small">${last.result === "W" ? "Win" : "Loss"} against ${esc(last.opp)} recorded.</div>
      <div class="two" style="margin-top:8px"><button class="big-btn next" data-act="next">Next match</button><button class="big-btn ghost" data-act="finish">Finish cube</button></div>
      <button class="link" data-act="undo">Undo</button>`
  };
}

// ---------- LOOKS: mana icons, redraw helpers ----------
// Official mana symbols (from Scryfall, © Wizards of the Coast). Each one is a complete circle,
// so we paste the SVG straight into the page; no image has to be downloaded.
const ICONS = {
  W: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><g fill='none'><circle fill='#F8F6D8' cx='50' cy='50' r='50'/><path d='M97.691 57.064c-6.561-3.699-10.768-5.551-12.617-5.551-1.344 0-2.395 1.032-3.154 3.092-.758 2.063-2.27 3.09-4.541 3.09-.926 0-2.818-.336-5.678-1.008-1.598 2.44-2.398 3.996-2.398 4.668 0 .926.689 2.016 2.064 3.281 1.375 1.262 2.535 1.891 3.482 1.891.602 0 1.416-.125 2.449-.379 1.031-.25 1.721-.377 2.064-.377 1.033 0 1.547 1.893 1.547 5.678 0 3.617-.84 9.168-2.523 16.654-2.188-8.58-4.5-12.871-6.938-12.871-.338 0-1.031.252-2.082.76-1.053.502-1.83.754-2.334.754-2.438 0-4.625-2.227-6.561-6.688-3.869.59-5.805 2.567-5.805 5.934 0 1.684.777 3.027 2.336 4.035 1.553 1.008 2.334 1.727 2.334 2.145 0 2.273-3.324 5.764-9.969 10.473-3.531 2.523-5.973 4.289-7.316 5.297 1.174-1.512 2.352-3.487 3.533-5.928 1.344-2.775 2.018-4.92 2.018-6.436 0-.84-.967-2.02-2.902-3.533-1.936-1.512-2.9-3.111-2.9-4.793 0-1.428.502-3.193 1.512-5.299-1.094-1.262-2.395-1.895-3.91-1.895-3.365 0-5.045 1.096-5.045 3.28v3.406c.082 2.776-2.02 4.164-6.311 4.164-3.279 0-8.791-.759-16.527-2.271 8.748-2.188 13.121-4.711 13.121-7.57 0 .336-.168-.672-.504-3.028-.338-2.604 1.514-4.961 5.551-7.063-.758-3.867-2.773-5.806-6.057-5.806-.504 0-1.432.884-2.775 2.647-1.346 1.771-2.607 2.652-3.783 2.652-2.02 0-4.629-2.186-7.822-6.563-1.516-2.184-3.83-5.424-6.941-9.715 1.934 1.012 3.869 2.02 5.805 3.031 2.523 1.176 4.541 1.766 6.057 1.766 1.178 0 2.334-1.031 3.469-3.092 1.135-2.061 2.629-3.092 4.479-3.092.254 0 1.936.504 5.047 1.516 1.596-2.439 2.398-4.248 2.398-5.426 0-1.01-.611-2.166-1.83-3.471-1.221-1.303-2.334-1.955-3.344-1.955-.422 0-1.072.125-1.957.379-.881.252-1.533.379-1.953.379-1.516 0-2.273-1.893-2.273-5.678 0-1.01.969-6.77 2.904-17.285-.086 1.26.461 3.617 1.639 7.064 1.43 4.207 3.111 6.309 5.049 6.309.334 0 1.008-.252 2.018-.758 1.008-.504 1.807-.754 2.396-.754 1.934 0 3.531 1.094 4.795 3.277l1.893 3.406c1.766 0 3.238-.629 4.414-1.891 1.178-1.262 1.768-2.777 1.768-4.543 0-1.85-.777-3.26-2.334-4.227-1.559-.967-2.336-1.703-2.336-2.207 0-1.768 2.777-4.752 8.328-8.958 4.457-3.363 7.359-5.34 8.707-5.93-3.617 4.879-5.426 8.451-5.426 10.724 0 1.178.713 2.441 2.145 3.785 1.766 1.598 2.775 2.734 3.027 3.406.84 1.938.756 4.586-.252 7.949 2.271 1.6 3.994 2.396 5.174 2.396 2.436 0 3.658-1.264 3.658-3.785 0-.252-.105-1.051-.314-2.396-.213-1.344-.273-2.102-.191-2.271.336-1.178 2.65-1.768 6.939-1.768 2.691 0 8.283.758 16.781 2.273-1.852.504-4.627 1.26-8.326 2.27-3.365 1.01-5.049 2.145-5.049 3.406 0 .59.209 1.598.631 3.027.42 1.432.633 2.48.633 3.156 0 1.176-.758 2.27-2.271 3.277l-4.291 3.031c1.01 1.852 1.682 2.945 2.02 3.279.84 1.008 1.975 1.514 3.406 1.514 1.01 0 1.934-.883 2.775-2.648.84-1.768 2.188-2.65 4.037-2.65 2.27 0 4.838 2.104 7.697 6.311 1.593 2.36 4.075 5.933 7.44 10.727zm-28.007-7.316c0-5.381-1.979-10.051-5.932-14.006-3.953-3.953-8.621-5.93-14.004-5.93-5.469 0-10.18 1.957-14.131 5.869-3.953 3.91-5.973 8.6-6.055 14.066-.086 5.383 1.912 10.03 5.992 13.938 4.08 3.912 8.811 5.869 14.193 5.869 5.719 0 10.492-1.873 14.318-5.615 3.83-3.74 5.701-8.47 5.619-14.191zm-1.893 0c0 5.131-1.725 9.381-5.174 12.74-3.451 3.367-7.74 5.049-12.869 5.049-4.963 0-9.211-1.723-12.742-5.174-3.531-3.445-5.299-7.652-5.299-12.615 0-4.877 1.785-9.064 5.359-12.553 3.578-3.49 7.803-5.238 12.682-5.238 4.877 0 9.104 1.766 12.68 5.301 3.574 3.533 5.363 7.695 5.363 12.49z' fill='#0D0F0F'/></g></svg>",
  U: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><g fill='none'><circle fill='#C1D7E9' cx='50' cy='50' r='50'/><path d='M67.488 83.719c-4.787 4.871-10.684 7.307-17.688 7.307-7.861 0-14.098-2.69-18.711-8.073-4.359-5.127-6.537-11.662-6.537-19.606 0-8.543 3.717-18.286 11.15-29.224 6.064-8.969 13.199-16.83 21.402-23.58-1.197 5.469-1.793 9.355-1.793 11.662 0 5.299 1.664 10.467 4.996 15.508 4.102 5.98 7.219 10.426 9.357 13.328 3.332 5.043 4.998 9.955 4.998 14.737.002 7.093-2.391 13.074-7.174 17.941zm-.129-27.362c-1.281-2.861-2.777-4.762-4.486-5.703.256.514.385 1.24.385 2.18 0 1.795-.512 4.357-1.539 7.689l-1.664 5.127c0 2.99 1.492 4.486 4.484 4.486 3.16 0 4.742-2.095 4.742-6.281 0-2.134-.64-4.632-1.922-7.498z' fill='#0D0F0F'/></g></svg>",
  B: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\"><g fill=\"none\" fill-rule=\"evenodd\"><circle fill=\"#CAC5C0\" cx=\"50\" cy=\"50\" r=\"50\"/><path d=\"M90.695 48.14c0 5.463-2.008 9.189-6.02 11.175-1.172.58-4.85 1.365-11.037 2.36-4.012.663-6.018 2.194-6.018 4.592v10.058c0 .418.125 1.698.375 3.85l.377 3.975c0 1.242-.293 3.273-.879 6.085-1.588.33-3.428.702-5.518 1.12-.67-2.486-1.004-4.182-1.004-5.095 0-.411.105-1.034.313-1.863.207-.826.316-1.447.316-1.864 0-.575-.52-2.191-1.559-4.839h-1.945c-.258.414-.344.952-.26 1.613.334 1.408.459 2.607.377 3.6a282.655 282.655 0 0 1-5.895 3.974c-.586-.164-.793-.247-.629-.247v-8.816c-.164-.412-.584-.575-1.254-.497h-1.504l-1.504 11.67c-1.174.083-2.592.083-4.264 0-.588-2.73-1.631-6.785-3.135-12.167h-1.004c-.922 2.9-1.422 4.474-1.506 4.722 0 .33.104.97.314 1.922.207.953.313 1.593.313 1.924 0 .248-.084.868-.25 1.862l-.377 2.98a.862.862 0 0 1-.627.248c-2.508 0-4.182-.62-5.016-1.86-.836-1.244-1.172-2.982-1.004-5.219l1.004-14.898c0-.25.082-.58.25-.994.164-.414.25-.704.25-.868 0-.664-.711-1.989-2.131-3.975-.248-.08-1.549-.373-3.887-.87-1.424-.33-4.225-.909-8.402-1.739-5.771-1.073-8.654-5.668-8.654-13.782 0-12.086 5.018-22.143 15.051-30.173.414 2.236 1.127 5.214 2.129 8.94.754.168 2.385.54 4.891 1.117.504.167 3.053 1.078 7.652 2.733-2.344-1.408-5.393-3.682-9.156-6.83-1.422-1.655-2.133-4.426-2.133-8.316 0-.911 1.59-1.989 4.768-3.232 2.84-1.159 4.975-1.818 6.396-1.986 4.514-.577 7.984-.87 10.41-.87 10.449 0 18.891 2.65 25.328 7.949-2.088 2.402-5.684 4.964-10.783 7.696 2.008.083 4.934-.7 8.779-2.36 3.844-1.653 5.475-2.483 4.891-2.483.668 0 2.008 1.327 4.014 3.975 1.504 1.986 2.715 3.769 3.637 5.337 2.674 4.721 4.471 9.81 5.393 15.274 0 1.906.041 3.272.125 4.098v.994h.002Zm-48.031 2.235c0-3.558-1.568-6.932-4.703-10.122-3.137-3.187-6.502-4.778-10.096-4.778-3.178 0-5.977 1.335-8.402 4-2.426 2.666-3.637 5.625-3.637 8.874 0 2.83 1.379 4.666 4.139 5.498 1.756.5 4.219.793 7.398.874h6.898c5.598.083 8.403-1.366 8.403-4.346Zm13.668 15.4v-3.851a120.953 120.953 0 0 1-1.754-3.354c-.502-1.657-1.422-3.974-2.76-6.955l-1.381 14.529c0 1.16-.25 1.738-.752 1.738-.334 0-.584-.081-.752-.245-.586-8.776-.879-12.584-.879-11.427v-4.344c-.168-.251-.375-.375-.625-.375-2.844 2.901-4.264 7.576-4.264 14.032 0 3.56.33 5.753 1.002 6.582.67-.164 1.422-.455 2.258-.868.334-.167 1.295-.25 2.887-.25 1.584 0 3.51.497 5.766 1.49.836 0 1.254-2.234 1.254-6.703Zm28.344-17.303c0-3.333-1.254-6.312-3.762-8.935-2.51-2.622-5.395-3.936-8.652-3.936-3.512 0-6.795 1.591-9.846 4.778-3.053 3.187-4.578 6.519-4.578 9.996 0 2.9 1.42 4.346 4.264 4.346h14.422c5.433-.081 8.152-2.165 8.152-6.249Z\" fill=\"#0D0F0F\"/></g></svg>",
  R: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><g fill='none'><circle fill='#E49977' cx='50' cy='50' r='50'/><path d='M91.965 66.617c-3.736 8.912-11.16 13.367-22.275 13.367-2.037 0-4.246.254-6.621.762-3.564.764-5.346 1.828-5.346 3.186 0 .424.295.91.891 1.463.592.553 1.104.826 1.527.826-2.123 0-.68.064 4.326.191 5.008.127 8.148.191 9.422.191-7.383 4.326-19.732 6.319-37.043 5.981-5.688-.084-10.566-2.588-14.639-7.51-3.992-4.669-5.984-9.888-5.984-15.658 0-6.108 2.057-11.308 6.176-15.595 4.113-4.282 9.229-6.427 15.338-6.427 1.357 0 3.16.297 5.41.891 2.248.594 3.756.891 4.518.891 3.139 0 7.045-1.293 11.713-3.883 4.666-2.588 6.875-3.883 6.621-3.883-.85 8.912-3.82 14.896-8.914 17.948-3.648 2.123-5.473 4.201-5.473 6.236 0 1.273.764 2.293 2.291 3.057 1.188.595 2.502.892 3.945.892 2.207 0 4.371-1.356 6.494-4.071 2.119-2.718 3.055-5.177 2.801-7.386-.254-2.545-.084-5.603.51-9.164.168-1.02.783-2.27 1.844-3.754 1.061-1.486 2.016-2.398 2.865-2.738 0 .762-.275 2.037-.828 3.818-.553 1.781-.826 3.1-.826 3.947 0 1.867.508 3.309 1.527 4.326 1.525-.592 2.883-2.502 4.074-5.729 1.016-2.459 1.609-4.836 1.781-7.127-3.566-.17-6.982-1.781-10.248-4.838-3.268-3.057-4.9-6.365-4.9-9.928 0-.594.082-1.188.256-1.783.508.764 1.271 1.953 2.289 3.564 1.443 2.121 2.547 3.182 3.313 3.182 1.016 0 1.525-1.061 1.525-3.182 0-2.715-.723-5.176-2.164-7.383-1.613-2.631-3.693-3.947-6.238-3.947-1.189 0-2.971.637-5.344 1.91-2.379 1.271-4.543 1.91-6.492 1.91-.596 0-3.229-.766-7.895-2.293 8.23-1.355 12.348-2.586 12.348-3.691 0-2.885-5.645-4.838-16.93-5.855-1.105-.084-3.141-.254-6.111-.51.338-.424 2.758-.891 7.258-1.4 3.818-.422 6.492-.637 8.018-.637 20.197 0 33.012 9.805 38.443 29.408.934-.773 1.402-2.066 1.402-3.871 0-2.324-.68-5.25-2.037-8.777-.512-1.375-1.318-3.441-2.42-6.193 6.957 8.867 10.439 17.27 10.439 25.199 0 4.178-.979 7.973-2.93 11.381-1.27 2.303-3.65 5.244-7.127 8.826-3.48 3.58-5.857 6.352-7.131 8.313 4.668-1.271 7.725-2.248 9.168-2.928 3.223-1.44 6.15-3.606 8.783-6.492 0 1.106-.467 2.762-1.4 4.967zm-55.502-50.025c0 1.525-.85 2.502-2.545 2.926l-3.311.51c-1.189.594-2.928 2.928-5.219 7-.256-1.271-.637-3.053-1.146-5.346-.764.086-2.035.764-3.818 2.037-.764.594-1.996 1.484-3.693 2.672.512-3.055 2.207-6.148 5.094-9.293 3.055-3.477 6.025-5.217 8.91-5.217 3.818 0 5.728 1.572 5.728 4.711zm22.15 11.709c0 1.443-.785 2.654-2.355 3.629-1.57.977-3.119 1.465-4.646 1.465-2.037 0-3.863-1.146-5.473-3.438-1.955-2.801-3.947-4.625-5.984-5.477.424-.422.934-.635 1.529-.635.764 0 2.055.594 3.881 1.781 1.824 1.189 2.99 1.783 3.502 1.783.424 0 1.123-.594 2.1-1.783.975-1.188 2.057-1.781 3.246-1.781 2.8.001 4.2 1.487 4.2 4.456z' fill='#0D0F0F'/></g></svg>",
  G: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><g fill='none'><path d='M100 49.998c0 27.615-22.385 50.002-50.002 50.002-27.613 0-49.998-22.387-49.998-50.002 0-27.613 22.385-49.998 49.998-49.998 27.617 0 50.002 22.385 50.002 49.998z' id='Shape' fill='#A3C095'/><path d='M93.762 56.225c0 1.668-.645 3.164-1.936 4.498-1.289 1.332-2.77 1.998-4.436 1.998-2.662 0-4.623-1.25-5.869-3.748l-5.871-.25c-1.252 0-3.709.543-7.371 1.625-3.914 1.082-6.164 1.957-6.746 2.623-.916.998-1.664 3.332-2.248 6.996-.502 2.998-.748 5.205-.748 6.621 0 2.246.352 3.893 1.061 4.934.709 1.041 2.166 1.916 4.371 2.623 2.205.707 3.561 1.104 4.061 1.187.332 0 .873-.041 1.625-.125h1.498c1.08 0 2.205.17 3.373.5 1.666.5 2.375 1.166 2.125 2-1.168-.166-3.207.084-6.121.75l3.496 1.748c0 1-1.416 1.498-4.246 1.498-.752 0-1.771-.166-3.063-.498-1.291-.336-2.145-.5-2.559-.5h-1.625c-.082.832-.334 2.08-.75 3.746-1.418-.084-3.08-.918-4.996-2.498-1.918-1.58-3.123-2.373-3.621-2.373-.502 0-1.211.793-2.125 2.373-.918 1.58-1.375 2.664-1.375 3.248-1.082-.584-1.996-1.668-2.75-3.248-.332-1.084-.707-2.166-1.121-3.248-.832.084-2.375 1.834-4.621 5.248h-.627c-.166-.252-.795-2-1.873-5.248-2.582-.832-4.996-1.248-7.246-1.248-1.082 0-2.748.25-4.996.748l-3.496-.248c.498-.5 1.955-1.457 4.371-2.873 2.83-1.666 4.996-2.5 6.496-2.5.246 0 .578.043 1 .125.414.086.75.125 1 .125.578 0 1.518-.312 2.809-.938 1.291-.623 2.039-1.186 2.246-1.684.211-.504.316-1.793.316-3.875 0-4.746-1.25-8.285-3.75-10.617-2.168-2.082-5.746-3.58-10.744-4.498-1.332 4.746-5.08 7.123-11.24 7.123-2 0-3.998-1.207-5.996-3.623-1.996-2.416-2.996-4.623-2.996-6.621 0-3.082 1.287-5.621 3.869-7.623-2.08-2.162-3.121-4.369-3.121-6.617 0-2.084.643-3.914 1.936-5.5 1.291-1.578 2.977-2.496 5.059-2.748-.166-2.662.707-4.496 2.623-5.496-.916-.914-1.373-2.537-1.373-4.869 0-2.748.916-5.039 2.748-6.871 1.83-1.832 4.121-2.75 6.869-2.75 3 0 5.457 1.045 7.371 3.125 2.416-8.244 7.621-12.367 15.613-12.367 4.164 0 7.828 1.666 10.994 4.998 1.166 1.248 1.748 1.916 1.748 1.996-1 0-.498-.188 1.5-.561 1.996-.375 3.453-.563 4.373-.563 3.246 0 6.119 1.207 8.619 3.623 2.164 2.166 3.664 4.912 4.498 8.244.58.084 1.498.332 2.748.748 1.83.92 2.748 2.498 2.748 4.748 0 .418-.336 1.209-1 2.373 5.328 2.998 7.994 7.162 7.994 12.492 0 1.498-.582 3.584-1.748 6.247 2.166 1.247 3.246 3.081 3.246 5.495zm-51.467 5.496v-1.623c0-1.914-.936-3.664-2.809-5.246-1.875-1.582-3.77-2.373-5.684-2.373-2.334 0-4.496.541-6.496 1.621 4.413-.248 9.411 2.293 14.989 7.621zm-2.246-15.489c-1.25-1.418-2.332-2.875-3.25-4.373-3.498.916-5.246 1.957-5.246 3.121 1-.08 2.457.105 4.371.564 1.914.459 3.291.688 4.125.688zm7.621-3.873v-5.496c-2-.332-3.211-.5-3.623-.5v1.873l3.623 4.123zm16.238-3.498c-1-.416-2.875-1.25-5.621-2.498v10.742c3.912-2.25 5.785-4.998 5.621-8.244zm6.867 14.741l-2.746-3.373c-1.664 1.167-3.352 2.354-5.061 3.561-1.709 1.207-3.186 2.563-4.432 4.06 3.747-2.002 7.829-3.414 12.239-4.248z' fill='#0D0F0F'/></g></svg>"
};
const icon = (id, size = 20) => ICONS[id].replace("<svg ", `<svg width="${size}" height="${size}" aria-hidden="true" `);

// Only touch the page if the HTML really changed (so animations don't replay for nothing).
function setHTML(id, html) { const el = $(id); if (el._h !== html) { el.innerHTML = html; el._h = html; } }
// Restart the slide-in animation on an element.
function replay(ids) { ids.forEach(id => { const el = $(id); el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }); }
let lastKey, prevOn = {};   // lastKey = which screen we drew last, prevOn = which colors were already on

// ---------- EDIT / DELETE A MATCH (in a finished cube) ----------
function matchRow(m, ci, mi) {
  const e = S.edit;
  if (e && e.ci === ci && e.mi === mi) return `<div class="editbox">
    <span class="lbl">Opponent</span><input type="text" data-edit="opp" list="opps" value="${esc(e.opp)}"><datalist id="opps">${oppNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist>
    <span class="lbl" style="margin-top:10px">Their deck</span><input type="text" data-edit="oppDeck" value="${esc(e.oppDeck)}">
    <span class="lbl" style="margin-top:10px">Their colors</span><div class="picks">${pickBtns("data-ec", e.oppColors)}</div>
    <span class="lbl" style="margin-top:10px">Result</span>
    <div class="seg"><button class="${e.result === "W" ? "on" : ""}" data-ed="res" data-v="W">Win</button><button class="${e.result === "L" ? "on" : ""}" data-ed="res" data-v="L">Loss</button></div>
    <div class="two" style="margin-top:14px"><button class="big-btn next" data-ed="save">Save</button><button class="big-btn ghost" data-ed="cancel">Cancel</button></div>
    ${e.confirm ? `<button class="link del" data-ed="delete">Tap again to delete this match</button>` : `<button class="link del" data-ed="ask">Delete match</button>`}</div>`;
  return `<button class="row open" data-ed="edit" data-mi="${mi}"><span>${esc(m.opp)}<br><span class="small">${esc(m.oppDeck || "—")}</span> ${dots(m.oppColors)}</span><b class="${m.result === "W" ? "w" : "l"}">${m.result === "W" ? "Win" : "Loss"} ›</b></button>`;
}

function editAct(a, el) {
  const cube = S.history[S.openCube];
  if (a === "edit") {
    const mi = +el.dataset.mi, m = cube.matches[mi];
    S.edit = {ci: S.openCube, mi, opp: m.opp === "Unknown" ? "" : m.opp, oppDeck: m.oppDeck, oppColors: [...m.oppColors], result: m.result, confirm: false};
  } else if (a === "res") S.edit.result = el.dataset.v;
  else if (a === "ask") S.edit.confirm = true;       // first tap on Delete only asks for confirmation
  else if (a === "cancel") S.edit = null;
  else if (a === "save") {
    const m = cube.matches[S.edit.mi];
    m.opp = S.edit.opp.trim() || "Unknown"; m.oppDeck = S.edit.oppDeck.trim(); m.oppColors = S.edit.oppColors; m.result = S.edit.result;
    S.edit = null;
  } else if (a === "delete") { cube.matches.splice(S.edit.mi, 1); S.edit = null; }
}

// ---------- ACHIEVEMENTS ----------
// S.ach is null while you browse the list; while you add/edit it holds a draft copy of the achievement.
const dim = img => `background-image:linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.65)),url('${img}')`;

function renderAch() {
  const a = S.ach;
  if (a) {
    const d = a.draft;
    return `<div class="card">
      <span class="lbl">Title</span><input type="text" data-ach="title" value="${esc(d.title)}" placeholder="e.g. Won on turn 3 with Doomsday">
      ${a.warn && !d.title.trim() ? `<div class="warn" style="margin-top:6px">Add a title first.</div>` : ""}
      <span class="lbl" style="margin-top:12px">What happened</span><textarea data-ach="desc" rows="4" placeholder="The play, the combo, the table\u2019s reaction...">${esc(d.desc)}</textarea>
      <span class="lbl" style="margin-top:12px">Background image (optional)</span>
      ${d.img ? `<div class="preview" style="${dim(d.img)}"></div>` : ""}
      <label class="filebtn">${d.img ? "Change image" : "Choose image"}<input type="file" accept="image/*" data-ach-img hidden></label>
      ${d.img ? `<button class="link" data-ach-act="noimg">Remove image</button>` : ""}
      <div class="two" style="margin-top:16px"><button class="big-btn next" data-ach-act="save">Save</button><button class="big-btn ghost" data-ach-act="cancel">Cancel</button></div>
      ${a.index === null ? "" : a.confirm ? `<button class="link del" data-ach-act="delete">Tap again to delete this achievement</button>` : `<button class="link del" data-ach-act="ask">Delete achievement</button>`}
    </div>`;
  }
  if (!S.achievements.length) return `<div class="card"><b>No achievements yet</b><p class="small">Tap the + button to record an epic play, a combo win, or anything worth remembering.</p></div>`;
  return S.achievements.map((x, i) => [x, i]).reverse().map(([x, i]) =>
    `<button class="ach" data-ach-act="open" data-i="${i}" style="${x.img ? dim(x.img) : ""}"><b>${esc(x.title)}</b>${x.desc ? `<span>${esc(x.desc)}</span>` : ""}<small>${new Date(x.date).toLocaleDateString()}</small></button>`).join("");
}

function achAct(a, el) {
  const list = S.achievements;
  if (a === "new") S.ach = {index: null, draft: {title: "", desc: "", img: ""}, confirm: false, warn: false};
  else if (a === "open") { const i = +el.dataset.i, x = list[i]; S.ach = {index: i, draft: {title: x.title, desc: x.desc, img: x.img}, confirm: false, warn: false}; }
  else if (a === "noimg") S.ach.draft.img = "";
  else if (a === "cancel") S.ach = null;
  else if (a === "ask") S.ach.confirm = true;
  else if (a === "delete") { list.splice(S.ach.index, 1); S.ach = null; saveAch(); }
  else if (a === "save") {
    const d = S.ach.draft;
    if (!d.title.trim()) { S.ach.warn = true; return; }          // a title is required
    const item = {title: d.title.trim(), desc: d.desc.trim(), img: d.img};
    if (S.ach.index === null) list.push({...item, date: new Date().toISOString()});
    else Object.assign(list[S.ach.index], item);
    S.ach = null; saveAch();
  }
}

// Shrink the chosen photo before saving it, so a few dozen of them still fit in the phone\u2019s storage.
function pickImage(file) {
  if (!file || !S.ach) return;
  const reader = new FileReader();
  reader.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 900 / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      S.ach.draft.img = c.toDataURL("image/jpeg", 0.72);
      render();
    };
    im.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// ---------- BACKUP: export / import ----------
function exportData() {
  const data = {app: "cube-app", version: 1, exportedAt: new Date().toISOString(),
                cube: S.cube, history: S.history, achievements: S.achievements};
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], {type: "application/json"}));
  a.download = "cube-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function readImport(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      const ok = d && d.app === "cube-app" && Array.isArray(d.history) && d.cube && d.cube.phase &&
                 d.history.every(h => Array.isArray(h.matches) && Array.isArray(h.colors));
      if (!ok) throw new Error("bad file");
      S.backup = {data: d};
    } catch (e) { S.backup = {error: "That file isn\u2019t a backup from this app."}; }
    render();
  };
  r.readAsText(file);
}

function bkAct(a) {
  if (a === "export") exportData();
  else if (a === "cancel") S.backup = null;
  else if (a === "apply" && S.backup && S.backup.data) {              // import REPLACES what is on this device
    const d = S.backup.data;
    S.cube = d.cube; S.history = d.history; S.achievements = Array.isArray(d.achievements) ? d.achievements : []; fixTypes();
    S.openCube = null; S.edit = null; S.ach = null;
    saveAch();
    S.backup = {done: true};
  }
}

function renderBackup() {
  const b = S.backup, n = h => h.reduce((t, c) => t + c.matches.length, 0);
  let result = "";
  if (b && b.error) result = `<p class="warn" style="margin-top:12px">${b.error}</p>`;
  if (b && b.done) result = `<p style="margin-top:12px"><b class="w">Backup restored.</b></p>`;
  if (b && b.data) result = `<div class="editbox"><p>This backup has <b>${b.data.history.length}</b> cubes (${n(b.data.history)} matches) and <b>${(b.data.achievements || []).length}</b> achievements.</p>
      <p class="small">Restoring replaces everything currently on this device.</p>
      <div class="two"><button class="big-btn next" data-bk="apply">Replace my data</button><button class="big-btn ghost" data-bk="cancel">Cancel</button></div></div>`;
  return `<div class="card"><span class="lbl">On this device</span>
      <p>${S.history.length} cubes \u00b7 ${n(S.history)} matches \u00b7 ${S.achievements.length} achievements</p>
      <button class="primary" data-bk="export">Export backup</button>
      <p class="small">Saves one file (cubes, matches and achievements with their images). Keep a copy somewhere safe.</p></div>
    <div class="card"><span class="lbl">Restore from a backup</span>
      <label class="primary" style="background:transparent;color:var(--text);border:1px solid var(--line)">Choose backup file<input type="file" id="importfile" accept=".json,application/json" hidden></label>
      ${result}</div>`;
}

// File pickers report back through "change" (not "click").
document.addEventListener("change", e => {
  if (e.target.matches("[data-ach-img]")) pickImage(e.target.files[0]);
  if (e.target.dataset.lifeImg) { pickLifeImage(e.target.files[0], e.target.dataset.lifeImg); e.target.value = ""; }
  if (e.target.id === "importfile") { readImport(e.target.files[0]); e.target.value = ""; }
});

// ---------- LIFE COUNTER ----------
// S.life holds both players: "opp" (top half, upside down) and "me" (bottom half).
function freshLife(oppName, start = 20) {
  const p = () => ({life: start, poison: 0, monarch: false, init: false});
  return {start, oppName, p: {opp: p(), me: p()}};
}
function saveLifeImg() { try { localStorage.setItem(KEY + "-life-img", JSON.stringify(S.lifeImg)); } catch (e) { saveFailed = true; } }

const SIGILS = {   // small icons drawn as SVG paths (24x24 grid); they use currentColor
  monarch: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z"/>',
  init: '<path fill-rule="evenodd" d="M5 20V9h2V6h2v2h2V6h2v2h2V6h2v3h2v11H5zM10 20v-3.5a2 2 0 014 0V20z"/>',
  poison: '<path fill-rule="evenodd" d="M12 5C8.7 5 6.2 7.3 6.2 10.4c0 1.9 1 3.3 2.3 4.1V18h7v-3.5c1.3-.8 2.3-2.2 2.3-4.1C17.8 7.3 15.3 5 12 5zM9.6 9.4a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM14.4 9.4a1.5 1.5 0 100 3 1.5 1.5 0 000-3z"/>'
};
const sigil = (name, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${SIGILS[name]}</svg>`;

let lastPanel = null;   // which panel was open at the last redraw (so only a newly opened panel animates)
function lifePanel(who) {
  const p = S.life.p[who], img = S.lifeImg[who];
  return `<div class="lpanel ${lastPanel === who ? "" : "slide"}">
    <div class="tiles">
      <button class="tile ${p.monarch ? "on" : ""}" data-life="monarch" data-who="${who}" aria-label="Monarch">${sigil("monarch", 30)}</button>
      <button class="tile ${p.init ? "on" : ""}" data-life="init" data-who="${who}" aria-label="Initiative">${sigil("init", 30)}</button>
      <button class="tile ${p.poison ? "on bad" : ""}" data-pz="${who}" aria-label="Poison counters">${sigil("poison", 26)}<b>${p.poison}</b></button>
    </div>
    <p class="hint">Poison: tap to add 1, hold to remove 1</p>
    <label class="lrow">${img ? "Change image" : "Background image"}<input type="file" accept="image/*" data-life-img="${who}" hidden></label>
    ${img ? `<button class="lrow" data-life="noimg" data-who="${who}">Remove image</button>` : ""}
    <button class="lrow" data-life="reset" data-who="${who}">Reset game</button>
  </div>`;
}

function renderLife() {
  const L = S.life;
  const half = who => {
    const p = L.p[who], img = S.lifeImg[who];
    const name = who === "me" ? "You" : (L.oppName || "Opponent");
    return `<div class="half ${who}" style="${img ? `--img:url('${img}')` : ""}">
      <div class="zones"><div class="zone" data-lz="${who}:-"><span>\u2212</span></div><div class="zone" data-lz="${who}:+"><span>+</span></div></div>
      <div class="lnum" data-lnum="${who}">${p.life}</div>
      <div class="lname">${esc(name)}</div>
      <div class="badges">${p.monarch ? `<span class="pill">${sigil("monarch", 18)}</span>` : ""}${p.init ? `<span class="pill">${sigil("init", 18)}</span>` : ""}${p.poison ? `<span class="pill bad">${sigil("poison", 18)} ${p.poison}</span>` : ""}</div>
      <button class="flap" data-life="panel" data-who="${who}" aria-label="Status and background">${S.lifePanel === who ? "\u203a" : "\u2039"}</button>
      ${S.lifePanel === who ? lifePanel(who) : ""}
    </div>`;
  };
  const out = `<div class="lifewrap">${half("opp")}
    <div class="mid">${S.cube.phase !== "setup" ? `<button class="matchbtn" data-life="match">Match \u203a</button>` : ""}<button class="burger" data-menu="1" aria-label="Menu">\u2630</button></div>
    ${half("me")}</div>`;
  lastPanel = S.lifePanel;
  return out;
}

function lifeAct(a, who) {
  const L = S.life, p = who && L.p[who];
  if (a === "start") { S.life = freshLife(S.cube.opp.trim()); S.view = "life"; S.menu = false; S.lifePanel = null; }   // from the cube screen
  else if (a === "reset") { S.life = freshLife(L.oppName); S.lifePanel = null; }
  else if (a === "panel") S.lifePanel = S.lifePanel === who ? null : who;
  else if (a === "monarch") { const on = !p.monarch; L.p.me.monarch = L.p.opp.monarch = false; p.monarch = on; }   // only one monarch
  else if (a === "init") { const on = !p.init; L.p.me.init = L.p.opp.init = false; p.init = on; }                   // only one initiative
  else if (a === "noimg") { S.lifeImg[who] = ""; saveLifeImg(); }
  else if (a === "match") S.view = "cube";
}
// Ask the browser to hide its own bars while the life counter is open (needs a tap to be allowed).
function setFullscreen(on) {
  try {
    const d = document, el = d.documentElement;
    if (on && !d.fullscreenElement) el.requestFullscreen({navigationUI: "hide"}).catch(() => {});
    if (!on && d.fullscreenElement) d.exitFullscreen().catch(() => {});
  } catch (e) {}
}
// Poison counters stay between 0 and 10.
function poisonChange(who, d) {
  const p = S.life.p[who];
  p.poison = Math.max(0, Math.min(10, p.poison + d));
  render();
}

// Life changes update only the numbers on screen (no full redraw), so holding a finger down stays smooth.
function lifeChange(who, d) {
  if (S.view !== "life") return;
  S.life.p[who].life += d;
  document.querySelectorAll("[data-lnum]").forEach(el => { el.textContent = S.life.p[el.dataset.lnum].life; });
  const el = document.querySelector(`[data-lnum="${who}"]`);          // little "bump" animation on the number
  if (el) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
  $("app")._h = null;   // the screen was edited by hand, so forget the cached HTML: the next redraw must really happen
  save();
}
// Life: tap = 1, hold = 5 (repeating every half second while the finger stays down).
// Poison: tap = +1, hold = -1.
let hold = null;
document.addEventListener("pointerdown", e => {
  const z = e.target.closest("[data-lz],[data-pz]");
  if (!z) return;
  let tap, long, repeat = false;
  if (z.dataset.pz) {
    const who = z.dataset.pz;
    tap = () => poisonChange(who, 1); long = () => poisonChange(who, -1);
  } else {
    const [who, sign] = z.dataset.lz.split(":"), d = sign === "+" ? 1 : -1;
    tap = () => lifeChange(who, d); long = () => lifeChange(who, d * 5); repeat = true;
  }
  const h = hold = {tap, fired: false};
  h.timer = setTimeout(() => {
    h.fired = true;
    if (navigator.vibrate) navigator.vibrate(15);
    long();
    if (repeat) h.repeat = setInterval(long, 500);
  }, 450);
});
function endHold(e) {
  if (!hold) return;
  clearTimeout(hold.timer); clearInterval(hold.repeat);
  if (!hold.fired && e.type === "pointerup") hold.tap();
  hold = null;
}
document.addEventListener("pointerup", endHold);
document.addEventListener("pointercancel", endHold);
document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest("[data-lz],[data-pz]")) e.preventDefault(); });

function pickLifeImage(file, who) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 800 / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      S.lifeImg[who] = c.toDataURL("image/jpeg", 0.65);
      saveLifeImg(); render();
    };
    im.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// ---------- STATS ----------
const GUILDS = {WU:"Azorius", UB:"Dimir", BR:"Rakdos", RG:"Gruul", WG:"Selesnya", WB:"Orzhov", UR:"Izzet", BG:"Golgari", WR:"Boros", UG:"Simic",
  WUG:"Bant", WUB:"Esper", UBR:"Grixis", BRG:"Jund", WRG:"Naya", WBG:"Abzan", WUR:"Jeskai", UBG:"Sultai", WBR:"Mardu", URG:"Temur"};
const comboKey = ids => [...ids].sort((a, b) => "WUBRG".indexOf(a) - "WUBRG".indexOf(b)).join("");   // always W,U,B,R,G order
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;

// Opponent names seen so far (case-insensitive), used to suggest names while typing.
function oppNames() {
  const seen = {};
  [...S.history.flatMap(h => h.matches), ...S.cube.matches].forEach(m => {
    const k = m.opp.toLowerCase();
    if (m.opp !== "Unknown" && !seen[k]) seen[k] = m.opp;
  });
  return Object.values(seen);
}

function cubeDetail(h, ci) {
  const w = h.matches.filter(m => m.result === "W").length;
  return {
    html: `<div class="card"><b>${esc(h.name || "Untitled")}</b> ${dots(h.colors)} <span class="badge">${h.type}</span>
      <div class="small">${new Date(h.date).toLocaleDateString()} · ${w}–${h.matches.length - w} · ${h.matches.length} matches</div></div>
      <div class="card"><span class="lbl">Matchups</span>${h.matches.map(m =>
        matchRow(m, ci, h.matches.indexOf(m))).join("")}</div>`,
    bar: `<button class="primary" data-open="">Back to cubes</button>`
  };
}

// The Vintage / Modern switches (both on = merged). Used on the Stats screen and the cube history.
function typeFilter() {
  return `<div class="card"><span class="lbl">Show cubes</span><div class="seg">${TYPES.map(t =>
    `<button class="${S.show[t] ? "on" : ""}" data-ftype="${t}">${t}</button>`).join("")}</div></div>`;
}
function toggleType(t) {
  const other = TYPES.find(x => x !== t);
  if (S.show[t] && !S.show[other]) return;      // never switch both off
  S.show[t] = !S.show[t];
}

function renderStats() {
  const cubes = S.history.filter(h => S.show[h.type]);
  const filter = typeFilter();
  if (!cubes.length) return filter + `<div class="card"><b>No finished cubes${S.history.length ? " of this type" : ""} yet</b><p class="small">Finish a cube on the Cube tab and your stats show up here.</p></div>`;
  // One flat list of every match, remembering which colors the deck had.
  const matches = cubes.flatMap(h => h.matches.map(m => ({...m, deck: h.colors})));
  const isWin = m => m.result === "W";
  const wins = matches.filter(isWin).length;

  // 1. Color usage = how many cubes each color was in
  const used = COLORS.map(c => ({...c, n: cubes.filter(h => h.colors.includes(c.id)).length}));
  const maxN = Math.max(...used.map(c => c.n)), minN = Math.min(...used.map(c => c.n));
  const usage = used.slice().sort((a, b) => b.n - a.n).map(c =>
    `<div class="srow">${dots([c.id])}<div class="bar"><i style="width:${pct(c.n, maxN)}%;background:${c.hex}"></i></div><b>${c.n}</b></div>`).join("");
  const favLeast = maxN === minN ? `<p class="small">All colors used equally so far.</p>` :
    `<div class="two" style="margin-top:10px"><div><span class="lbl">Favourite</span>${dots(used.filter(c => c.n === maxN).map(c => c.id))}</div>
     <div><span class="lbl">Least used</span>${dots(used.filter(c => c.n === minN).map(c => c.id))}</div></div>`;

  // 2. Most common exact 2- and 3-color decks
  const combos = size => {
    const t = {};
    cubes.filter(h => h.colors.length === size).forEach(h => { const k = comboKey(h.colors); t[k] = (t[k] || 0) + 1; });
    const rows = Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return rows.length ? rows.map(([k, n]) => `<div class="row"><span>${dots([...k])} ${GUILDS[k]}</span><b>×${n}</b></div>`).join("") : `<div class="small">None yet</div>`;
  };

  // 3. Winrate per opponent (same name, ignoring capitals)
  const opp = {};
  matches.filter(m => m.opp !== "Unknown").forEach(m => {
    const k = m.opp.toLowerCase();
    const o = opp[k] || (opp[k] = {name: m.opp, w: 0, l: 0});
    if (isWin(m)) o.w++; else o.l++;
  });
  const oppRows = Object.values(opp).sort((a, b) => (b.w + b.l) - (a.w + a.l) || b.w - a.w).map(o =>
    `<div class="row"><span>${esc(o.name)}</span><span><b>${pct(o.w, o.w + o.l)}%</b> <span class="small">${o.w}–${o.l}</span></span></div>`).join("") || `<div class="small">No named opponents yet</div>`;

  // 4. Winrate WITH each color vs WITHOUT it
  const wr = a => a.length ? 100 * a.filter(isWin).length / a.length : null;
  const colorRows = COLORS.map(c => {
    const wi = matches.filter(m => m.deck.includes(c.id)), wo = matches.filter(m => !m.deck.includes(c.id));
    return {c, wi, wo, a: wr(wi), b: wr(wo)};
  }).filter(x => x.wi.length).sort((x, y) => (y.a - (y.b ?? y.a)) - (x.a - (x.b ?? x.a)));
  const colorHtml = colorRows.map(({c, wi, wo, a, b}) => {
    const diff = b === null ? null : Math.round(a - b);
    const small = wi.length < 10 || wo.length < 10 ? " · small sample" : "";
    return `<div class="row"><span>${dots([c.id])} <b>${Math.round(a)}%</b> <span class="small">with it (${wi.length})</span><br>
      <span class="small">${b === null ? "no matches without it" : `${Math.round(b)}% without it (${wo.length})`}${small}</span></span>
      ${diff === null ? "" : `<b class="${diff >= 0 ? "w" : "l"}">${diff >= 0 ? "+" : ""}${diff}</b>`}</div>`;
  }).join("");

  return filter + `<div class="card"><b>${cubes.length}</b> cubes · <b>${matches.length}</b> matches · <b>${pct(wins, matches.length)}%</b> won</div>
    <div class="card"><span class="lbl">Color usage (cubes)</span>${usage}${favLeast}</div>
    <div class="card"><span class="lbl">Most common 2-color decks</span>${combos(2)}<span class="lbl" style="margin-top:14px">Most common 3-color decks</span>${combos(3)}</div>
    <div class="card"><span class="lbl">Winrate by opponent</span>${oppRows}</div>
    <div class="card"><span class="lbl">Winrate by color</span>${colorHtml}
      <p class="small">The number on the right is your winrate with the color minus your winrate without it, in points. Under about 10 matches it is mostly noise. Stats count finished cubes only.</p></div>`;
}

// ---------- SOLVER ----------
function solve() {
  const N = S.deck, slots = Math.max(0, S.lands - S.nonbasic), target = S.target / 100;
  const info = COLORS.filter(c => S[c.id].on).map(c => {
    const s = S[c.id];
    const seen = Math.min(N, 6 + s.t);                       // 7 cards + draws, on the play
    const need = minSources(N, seen, s.p, target);
    const rocks = s.t >= 3 ? Math.floor(s.r / 2) : 0;        // rocks/dorks: half value, turn 3+
    const have = s.l + rocks;
    return {...c, need, have, deficit: Math.max(0, need - have), w: s.w, k: s.p, seen};
  });
  const totalDef = info.reduce((a, x) => a + x.deficit, 0);
  const over = totalDef > slots;
  let add;
  if (over) add = distribute(slots, info.map(x => x.deficit));
  else {
    const noWeights = info.every(x => !x.w);
    const extra = distribute(slots - totalDef, info.map(x => noWeights ? 1 : x.w));
    add = info.map((x, i) => x.deficit + extra[i]);
  }
  // Real odds of casting each color's hardest card with the final source counts.
  const odds = info.map((x, i) => pAtLeast(N, x.have + add[i], x.seen, x.k));
  return {slots, info, add, over, totalDef, odds};
}

// ---------- UI BUILDING BLOCKS ----------
const stepper = (key, val, step = 1) =>
  `<div class="step"><button data-key="${key}" data-step="${-step}" aria-label="less">−</button><output>${val}</output><button data-key="${key}" data-step="${step}" aria-label="more">+</button></div>`;
const seg = (key, opts, val) =>
  `<div class="seg">${opts.map(o => `<button data-key="${key}" data-set="${o}" class="${o === val ? "on" : ""}">${o}</button>`).join("")}</div>`;
const field = (label, html) => `<div><span class="lbl">${label}</span>${html}</div>`;

function render() {
  save();
  const r = solve();
  const key = S.view + S.cube.phase + S.openCube + (S.ach ? "edit" : "");      // changes when we move to a different screen
  if (key !== lastKey) { lastKey = key; replay(["app", "barin"]); }
  $("fab").style.display = S.view === "ach" && !S.ach ? "" : "none";
  document.body.classList.toggle("life", S.view === "life");   // the life counter uses the whole screen   // the + button only on the list

  const picker = `<div class="card"><span class="lbl">Colors in your deck</span><div class="picks">${COLORS.map(c =>
    `<button class="pick ${S[c.id].on ? "on" : ""}" style="--c:${c.hex}" data-toggle="${c.id}" aria-label="${c.name}" aria-pressed="${S[c.id].on}">${icon(c.id, 34)}</button>`).join("")}</div></div>`;

  const titles = {mana: "Manabase", cube: "Cube", stats: "Statistics", ach: "Achievements", backup: "Backup", life: "Life counter"};
  const menuBox = (S.menu ? `<div class="card menu">${[["mana", "Manabase solver"], ["cube", "Cube"], ["life", "Life counter"], ["stats", "Statistics"], ["ach", "Achievements"], ["backup", "Backup"]].map(([v, n]) =>
      `<button data-view="${v}" class="${S.view === v ? "on" : ""}">${n}</button>`).join("")}</div>` : "");
  const header = `<div class="topbar"><h1>${titles[S.view]}</h1><button class="burger" data-menu="1" aria-label="Menu">☰</button></div>` + menuBox;

  const settings = `<div class="card settings">
    ${field("Deck size", stepper("deck", S.deck))}
    ${field("Total lands", stepper("lands", S.lands))}
    ${field("Nonbasic lands locked", stepper("nonbasic", S.nonbasic))}
    ${field("Target odds (%)", stepper("target", S.target, 5))}
  </div>`;

  const colors = COLORS.filter(c => S[c.id].on).map(c => {
    const s = S[c.id], on = s.on;
    return `<div class="card color ${prevOn[c.id] ? "" : "enter"}" style="--c:${c.hex}">
      <div class="head"><span class="name"><span class="dot">${icon(c.id, 26)}</span>${c.name}</span>
        ${seg(c.id + ".p", [1, 2, 3], s.p)}</div>
      ${on ? `<div class="body">
        ${field("Cast hardest card by turn", seg(c.id + ".t", [1, 2, 3, 4, 5, 6], s.t))}
        <div class="three">
          ${field("Land sources", stepper(c.id + ".l", s.l))}
          ${field("Rocks/dorks", stepper(c.id + ".r", s.r))}
          ${field("Total pips", stepper(c.id + ".w", s.w))}
        </div></div>` : ""}
    </div>`;
  }).join("");

  const breakdown = r.info.length ? `<div class="card"><span class="lbl">Breakdown</span>${r.info.map((x, i) =>
    `<div class="row"><span>${x.name}<br><span class="small">needs ${x.need} sources · has ${x.have}</span></span>
     <span><b>${x.have + r.add[i]}</b> <span class="small">final · ${Math.round(r.odds[i] * 100)}%</span></span></div>`).join("")}
     <p class="small">Buttons at the top of each color card: pips on its hardest single card. Free mana like Moxen counts under land sources; rocks/dorks that cost mana count half, turn 3+.</p></div>` : "";

  setHTML("top", S.view === "life"
    ? (S.menu ? `<div class="backdrop" data-menu="1"></div>` + menuBox.replace('class="card menu"', 'class="card menu floatmenu"') : "")   // life view: no title bar, the menu floats
    : header + (saveFailed ? `<div class="card"><b class="l">Couldn’t save</b><p class="small">This app’s storage on your phone is full. Export a backup and remove some images.</p></div>` : ""));
  if (S.view === "cube") {            // cube screen draws its own page and its own bottom bar
    const cs = renderCube();
    setHTML("app", cs.html);
    setHTML("barin", cs.bar);
    $("bar").style.display = "";
    return;
  }
  if (S.view === "ach" || S.view === "backup" || S.view === "life") {
    setHTML("app", S.view === "ach" ? renderAch() : S.view === "life" ? renderLife() : renderBackup());
    $("bar").style.display = "none";
    return;
  }
  if (S.view !== "mana") {            // any other screen: show it and hide the results bar
    $("bar").style.display = "none";
    setHTML("app", renderStats());
    return;
  }
  $("bar").style.display = "";
  setHTML("app", settings + picker + colors + breakdown);
  prevOn = Object.fromEntries(COLORS.map(c => [c.id, S[c.id].on]));

  $("barin")._h = null;
  $("barin").innerHTML = r.info.length === 0
    ? `<span class="small">Turn on at least one color to begin.</span>`
    : `<span class="small">Add ${r.slots} basics:</span>` +
      (r.over ? `<div class="warn">Can’t hit ${S.target}% on every color (${r.totalDef} sources short). Best split shown; odds are in the breakdown.</div>` : "") +
      `<div class="chips">${r.info.map((x, i) => r.add[i] > 0
        ? `<span class="chip" style="--c:${x.hex}">${icon(x.id, 22)}<b>${r.add[i]}</b> ${x.basic}</span>` : "").join("")}</div>`;
}

// ---------- EVENTS ----------
// One listener for the whole page: any button with data-key changes the state, then we redraw.
const $ = id => document.getElementById(id);
document.addEventListener("click", e => {
  // Color toggles, menu button and menu items are handled first.
  const t = e.target.closest("[data-toggle],[data-view],[data-menu],[data-cc],[data-oc],[data-act],[data-open],[data-ed],[data-ec],[data-ach-act],[data-bk],[data-ctype],[data-ftype],[data-life]");
  if (t) {
    if (t.dataset.toggle) S[t.dataset.toggle].on = !S[t.dataset.toggle].on;
    if (t.dataset.view) { S.view = t.dataset.view; S.menu = false; S.openCube = null; S.edit = null; S.ach = null; S.backup = null; }
    if (t.dataset.menu) S.menu = !S.menu;
    if (t.dataset.cc) toggleIn(S.cube.colors, t.dataset.cc);
    if (t.dataset.oc) toggleIn(S.cube.oppColors, t.dataset.oc);
    if (t.dataset.act) cubeAct(t.dataset.act);
    if (t.dataset.open !== undefined) { S.openCube = t.dataset.open === "" ? null : +t.dataset.open; S.edit = null; }
    if (t.dataset.ec && S.edit) toggleIn(S.edit.oppColors, t.dataset.ec);
    if (t.dataset.ed) editAct(t.dataset.ed, t);
    if (t.dataset.achAct) achAct(t.dataset.achAct, t);
    if (t.dataset.bk) bkAct(t.dataset.bk);
    if (t.dataset.ctype) S.cube.type = t.dataset.ctype;
    if (t.dataset.ftype) toggleType(t.dataset.ftype);
    if (t.dataset.view) setFullscreen(t.dataset.view === "life");
    if (t.dataset.life === "start") setFullscreen(true);
    if (t.dataset.life === "match") setFullscreen(false);
    if (t.dataset.life) lifeAct(t.dataset.life, t.dataset.who);
    render();
    return;
  }
  const b = e.target.closest("button[data-key]");
  if (!b) return;
  const [a, k] = b.dataset.key.split(".");
  const obj = k ? S[a] : S, f = k || a;
  obj[f] = b.dataset.set !== undefined ? +b.dataset.set : Math.max(f === "deck" ? 1 : 0, obj[f] + +b.dataset.step);
  render();
});
render();

// Register the service worker (offline support + lets Chrome offer "Install app").
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
