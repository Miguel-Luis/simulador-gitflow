(function () {
  "use strict";
  var R = document.getElementById('gfx');
  var svg = document.getElementById('graph'), lanesEl = document.getElementById('lanes');
  var scroll = document.getElementById('scroll'), term = document.getElementById('term');
  var pane = document.getElementById('pane'), back = document.getElementById('back');
  var toastEl = document.getElementById('toast'), tip = document.getElementById('tip');
  var gw = document.getElementById('gw');

  var COL = {
    main: '#ffd166', develop: '#22d3ee', release: '#fb923c', hotfix: '#fb7185',
    f: ['#a78bfa', '#f472b6', '#a3e635', '#60a5fa', '#34d399', '#e879f9', '#facc15']
  };
  var MT = 32, LS = 36, ML = 50, CS = 64, H = 290;
  function laneY(l) { return MT + l * LS; }
  function cx(c) { return ML + c * CS; }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (m) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m];
    });
  }
  function ldesc(t) {
    return ({
      main: 'producción', develop: 'integración', feature: 'desarrollo',
      release: 'estabilización', hotfix: 'urgente'
    })[t] || '';
  }

  var G, coBranch = null, mode = 'tut', stepIndex = 0;
  var rendered = new Set(), closed = new Set(), prodVersion = [1, 0, 0];
  function newState() { return { branches: {}, commits: [], nextCol: 0, seq: 0, head: null }; }

  function clearLog() { term.innerHTML = ''; }
  function logCmd(c) {
    var d = document.createElement('div'); d.className = 'tl';
    d.innerHTML = '<span class="pr">$</span> <span class="cm">' + esc(c) + '</span>';
    term.appendChild(d); term.scrollTop = term.scrollHeight;
  }
  function logCmt(c) {
    var d = document.createElement('div'); d.className = 'tl ct';
    d.textContent = '# ' + c; term.appendChild(d); term.scrollTop = term.scrollHeight;
  }

  function ensureCo(b) { if (coBranch !== b) { logCmd('git checkout ' + b); coBranch = b; } }
  function addBranch(name, type, lane, color, from) {
    G.branches[name] = {
      name: name, type: type, lane: lane, color: color,
      head: from ? G.branches[from].head : null, parent: from || null, version: null
    };
    if (from) logCmd('git checkout -b ' + name + ' ' + from);
    coBranch = name;
  }
  function doCommit(branch, msg, kind) {
    ensureCo(branch); var b = G.branches[branch];
    var c = {
      id: 'c' + (G.seq++), branch: branch, lane: b.lane, color: b.color, col: G.nextCol++,
      parents: b.head ? [b.head] : [], message: msg, kind: kind || 'commit', tag: null
    };
    G.commits.push(c); b.head = c.id; G.head = branch;
    logCmd('git commit -m "' + msg + '"'); return c;
  }
  function doMerge(source, target, msg, tag) {
    ensureCo(target); var t = G.branches[target], s = G.branches[source];
    var c = {
      id: 'c' + (G.seq++), branch: target, lane: t.lane, color: t.color, col: G.nextCol++,
      parents: [t.head, s.head], message: msg, kind: 'merge', tag: tag || null
    };
    G.commits.push(c); t.head = c.id; G.head = target;
    logCmd('git merge --no-ff ' + source); if (tag) logCmd('git tag ' + tag); return c;
  }

  function edge(p, c) {
    var x1 = cx(p.col), y1 = laneY(p.lane), x2 = cx(c.col), y2 = laneY(c.lane), d;
    if (y1 === y2) d = 'M' + x1 + ',' + y1 + ' L' + x2 + ',' + y2;
    else { var mx = (x1 + x2) / 2; d = 'M' + x1 + ',' + y1 + ' C' + mx + ',' + y1 + ' ' + mx + ',' + y2 + ' ' + x2 + ',' + y2; }
    var col = c.color;
    if (p.lane !== c.lane && c.kind === 'merge') col = p.color;
    var key = p.id + '>' + c.id, isNew = !rendered.has(key); if (isNew) rendered.add(key);
    var dash = isNew ? ' stroke-dasharray="1600" stroke-dashoffset="1600"' : '';
    return '<path class="edge' + (isNew ? ' en' : '') + '" d="' + d + '" stroke="' + col + '"' + dash
      + ' style="filter:drop-shadow(0 0 3px ' + col + ')"/>';
  }
  function node(c) {
    var x = cx(c.col), y = laneY(c.lane), isNew = !rendered.has(c.id); if (isNew) rendered.add(c.id);
    var inner = '';
    if (c.kind === 'merge') inner += '<circle r="13.5" fill="none" stroke="' + c.color
      + '" stroke-width="1.3" opacity=".5"/>';
    inner += '<circle r="10" fill="#0a0f1c" stroke="' + c.color
      + '" stroke-width="2.6" style="filter:drop-shadow(0 0 7px ' + c.color + ')"/>';
    inner += '<circle r="' + (c.kind === 'merge' ? 4.6 : 3.7) + '" fill="' + c.color + '"/>';
    if (c.kind === 'init') inner += '<circle r="6.6" fill="none" stroke="' + c.color
      + '" stroke-width="1" opacity=".55"/>';
    var tag = '';
    if (c.tag) {
      var w = c.tag.length * 7 + 15;
      tag = '<g transform="translate(0,-21)">'
        + '<line x1="0" y1="7" x2="0" y2="14" stroke="' + c.color + '" stroke-width="2"/>'
        + '<rect x="' + (-w / 2) + '" y="-10" width="' + w + '" height="19" rx="5" fill="' + c.color
        + '" style="filter:drop-shadow(0 0 6px ' + c.color + ')"/>'
        + '<text class="tagt" y="4" text-anchor="middle">' + esc(c.tag) + '</text></g>';
    }
    return '<g class="cnode' + (isNew ? ' en' : '') + '" data-id="' + c.id
      + '" transform="translate(' + x + ',' + y + ')"><g class="ni">' + tag + inner + '</g></g>';
  }
  function headRing(map) {
    if (!G.head) return ''; var b = G.branches[G.head]; if (!b || !b.head) return '';
    var c = map[b.head]; if (!c) return ''; var x = cx(c.col), y = laneY(c.lane);
    return '<circle class="hrP" cx="' + x + '" cy="' + y + '" r="15" fill="none" stroke="'
      + c.color + '" stroke-width="2"/><circle class="hrS" cx="' + x + '" cy="' + y
      + '" r="16.5" fill="none" stroke="' + c.color + '" stroke-width="1.2"/>';
  }
  function render() {
    var map = {}; G.commits.forEach(function (c) { map[c.id] = c; });
    var maxLane = 0;
    Object.keys(G.branches).forEach(function (k) {
      if (G.branches[k].lane > maxLane) maxLane = G.branches[k].lane;
    });
    H = Math.max(290, MT + (maxLane + 1) * LS + 24);
    var W = Math.max(560, ML * 2 + G.nextCol * CS), s = '';
    Object.keys(G.branches).map(function (k) { return G.branches[k]; })
      .sort(function (a, b) { return a.lane - b.lane; }).forEach(function (b) {
        var y = laneY(b.lane);
        s += '<line class="guide" x1="20" y1="' + y + '" x2="' + (W - 20) + '" y2="' + y
          + '" stroke="' + b.color + '"/>';
      });
    G.commits.forEach(function (c) {
      c.parents.forEach(function (pid) {
        var p = map[pid]; if (p) s += edge(p, c);
      });
    });
    G.commits.forEach(function (c) { s += node(c); });
    s += headRing(map);
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.innerHTML = s;
    renderLanes();
    requestAnimationFrame(function () {
      try { scroll.scrollTo({ left: scroll.scrollWidth, behavior: 'smooth' }); }
      catch (e) { scroll.scrollLeft = scroll.scrollWidth; }
    });
  }
  function renderLanes() {
    lanesEl.innerHTML = '';
    var track = document.createElement('div');
    track.className = 'lane-track';
    track.style.height = H + 'px';
    Object.keys(G.branches).map(function (k) { return G.branches[k]; })
      .sort(function (a, b) { return a.lane - b.lane; }).forEach(function (b) {
        var y = laneY(b.lane), d = document.createElement('div');
        d.className = 'lane' + (G.head === b.name ? ' on' : '') + (closed.has(b.name) ? ' cl' : '');
        d.style.top = (y - 14) + 'px';
        d.title = b.name;
        d.innerHTML = '<span class="dot" style="background:' + b.color
          + ';box-shadow:0 0 7px ' + b.color + '"></span>'
          + '<span class="lnm" style="color:' + b.color + '">' + b.name + '</span>'
          + (G.head === b.name ? '<span class="hb">HEAD</span>' : '');
        track.appendChild(d);
      });
    track.style.transform = 'translateY(' + (-scroll.scrollTop) + 'px)';
    lanesEl.appendChild(track);
  }

  function hideTip() { tip.classList.remove('on'); }
  function showTip(c, e) {
    var rect = gw.getBoundingClientRect();
    var kind = c.kind === 'merge' ? 'Commit de merge' : (c.kind === 'init' ? 'Commit inicial' : 'Commit');
    tip.innerHTML = '<div class="tb" style="color:' + c.color + '">' + esc(c.branch) + '</div>'
      + '<div class="tm">' + esc(c.message) + '</div>'
      + '<div class="tt">' + kind + (c.tag ? ' · ' + esc(c.tag) : '') + '</div>';
    var lx = e.clientX - rect.left + 12, ty = e.clientY - rect.top + 12;
    tip.style.left = Math.min(rect.width - 230, Math.max(6, lx)) + 'px';
    tip.style.top = Math.min(rect.height - 90, Math.max(6, ty)) + 'px';
    tip.classList.add('on');
  }
  svg.addEventListener('click', function (e) {
    var g = e.target.closest('.cnode'); if (!g) { hideTip(); return; }
    var id = g.getAttribute('data-id');
    var c = G.commits.filter(function (x) { return x.id === id; })[0];
    if (c) showTip(c, e);
  });

  scroll.addEventListener('scroll', function () {
    var track = lanesEl.firstElementChild;
    if (track) track.style.transform = 'translateY(' + (-scroll.scrollTop) + 'px)';
  });

  var panState = null;
  scroll.addEventListener('mousedown', function (e) {
    if (e.button !== 1) return;
    e.preventDefault();
    panState = {
      x: e.clientX, y: e.clientY,
      sx: scroll.scrollLeft, sy: scroll.scrollTop
    };
    scroll.classList.add('panning');
    hideTip();
  });
  document.addEventListener('mousemove', function (e) {
    if (!panState) return;
    scroll.scrollLeft = panState.sx - (e.clientX - panState.x);
    scroll.scrollTop = panState.sy - (e.clientY - panState.y);
  });
  function endPan() {
    if (panState) { panState = null; scroll.classList.remove('panning'); }
  }
  document.addEventListener('mouseup', endPan);
  document.addEventListener('mouseleave', endPan);
  scroll.addEventListener('auxclick', function (e) {
    if (e.button === 1) e.preventDefault();
  });

  function showModal(html) {
    back.innerHTML = '<div class="modal">' + html + '</div>';
    back.classList.add('on');
  }
  function closeModal() { back.classList.remove('on'); back.innerHTML = ''; }
  back.addEventListener('click', function (e) { if (e.target === back) closeModal(); });

  function filesFor(src) {
    if (src.indexOf('release') > -1) return [{ p: 'package.json', a: 1, d: 1 },
    { p: 'CHANGELOG.md', a: 46, d: 0 }, { p: 'src/config.js', a: 4, d: 3 }];
    if (src.indexOf('hotfix') > -1) return [{ p: 'src/payments/charge.js', a: 9, d: 5 },
    { p: 'tests/charge.test.js', a: 24, d: 0 }];
    var key = src.split('/')[1] || 'feature';
    return [{ p: 'src/' + key + '/' + key + '.js', a: 86, d: 2 }, { p: 'src/' + key + '/' + key + '.css', a: 38, d: 0 },
    { p: 'tests/' + key + '.test.js', a: 53, d: 0 }];
  }
  function prTitle(src) {
    if (src.indexOf('release') > -1) return 'Publicar versión ' + src.split('/')[1];
    if (src.indexOf('hotfix') > -1) return 'Corrección urgente ' + src.split('/')[1];
    return 'Nueva funcionalidad: ' + (src.split('/')[1] || src);
  }
  function prDesc(src) {
    if (src.indexOf('release') > -1) return 'Esta rama de release reúne los ajustes finales. Al aprobarla se publica en main con su tag y se sincroniza de vuelta en develop.';
    if (src.indexOf('hotfix') > -1) return 'Corrección crítica detectada en producción. Al aprobarla se despliega en main con un nuevo tag y se lleva también a develop.';
    return 'Esta funcionalidad está terminada y probada. Al aprobar este Pull Request se integra en develop con un commit de merge.';
  }
  function openPR(source, targetLabel, onApprove) {
    var sb = G.branches[source], files = filesFor(source), ta = 0, td = 0;
    files.forEach(function (f) { ta += f.a; td += f.d; });
    var rows = files.map(function (f) {
      return '<div class="fr"><span class="fp">' + esc(f.p) + '</span>'
        + '<span class="fa">+' + f.a + '</span><span class="fd">-' + f.d + '</span></div>';
    }).join('');
    showModal('<span class="prbadge">Pull Request</span>'
      + '<h4>' + esc(prTitle(source)) + '</h4>'
      + '<div class="flow"><span class="pill" style="color:' + sb.color + ';border-color:'
      + sb.color + '66;background:' + sb.color + '1f">' + esc(source) + '</span>'
      + '<span class="arr">&#8594;</span>'
      + '<span class="pill" style="color:' + COL.develop + ';border-color:' + COL.develop
      + '66;background:' + COL.develop + '1f">' + esc(targetLabel) + '</span></div>'
      + '<p class="pdesc">' + prDesc(source) + '</p>'
      + '<div class="fbox"><div class="fh">' + files.length + ' archivos &nbsp;·&nbsp; '
      + '<span class="fa">+' + ta + '</span> <span class="fd">-' + td + '</span></div>' + rows + '</div>'
      + '<div class="chk"><i>&#10003;</i>Verificaciones automáticas superadas</div>'
      + '<div class="chk"><i>&#10003;</i>Revisión de código aprobada</div>'
      + '<div class="pf-row"><button class="btn gh" data-x="c">Cerrar</button>'
      + '<button class="btn ok" data-x="a">Aprobar y mergear</button></div>');
    back.querySelector('[data-x="c"]').onclick = closeModal;
    back.querySelector('[data-x="a"]').onclick = function () { closeModal(); onApprove(); };
  }

  var STEPS = [
    {
      t: 'Nace el repositorio',
      c: 'main contiene siempre código estable y publicado.',
      html: '<p>Todo proyecto Gitflow comienza con la rama <b>main</b> (o <i>master</i>). Es la rama de <b>producción</b>: cada commit aquí es una versión estable.</p><p>Por eso nunca se programa directamente sobre main.</p>',
      apply: function () {
        logCmt('Simulación Gitflow — tutorial'); logCmd('git init');
        addBranch('main', 'main', 0, COL.main, null); doCommit('main', 'Initial commit', 'init');
      }
    },
    {
      t: 'La rama develop',
      c: 'develop es el punto de encuentro del trabajo del equipo.',
      html: '<p>A partir de main se crea <b>develop</b>, la rama de <b>integración</b>. Aquí se reúne el trabajo terminado antes de publicarlo.</p><p>main y develop son las <b>dos ramas permanentes</b>: nunca se borran.</p>',
      apply: function () {
        addBranch('develop', 'develop', 3, COL.develop, 'main');
        doCommit('develop', 'Configura el proyecto');
      }
    },
    {
      t: 'Una nueva funcionalidad',
      c: 'Una rama feature nace de develop y sirve a una sola funcionalidad.',
      html: '<p>Para algo nuevo se crea una rama <b>feature</b> desde develop. El trabajo queda <b>aislado</b>: experimentas sin afectar a nadie.</p><p>Cada <b>commit</b> es una fotografía de tu avance.</p>',
      apply: function () {
        addBranch('feature/login', 'feature', 4, COL.f[0], 'develop');
        doCommit('feature/login', 'Crea formulario de login');
        doCommit('feature/login', 'Valida credenciales');
      }
    },
    {
      t: 'Pull Request',
      c: 'El Pull Request es revisión y discusión antes de integrar.',
      html: '<p>Cuando la funcionalidad está lista se abre un <b>Pull Request</b>: una propuesta de integración.</p><p>El equipo <b>revisa el código</b>, comenta y aprueba. Es el control de calidad.</p><p>Revisa el PR y pulsa <b>Aprobar y mergear</b>.</p>',
      apply: function () { logCmt('Pull Request abierto: feature/login -> develop'); },
      enter: function () { openPR('feature/login', 'develop', function () { go(stepIndex + 1); }); }
    },
    {
      t: 'Merge del Pull Request',
      c: 'El merge integra la feature; el commit de merge deja huella.',
      html: '<p>Aprobado el PR, la feature se <b>fusiona</b> en develop. Con <code>--no-ff</code> se crea un <b>commit de merge</b> que deja constancia.</p><p>La rama feature ya cumplió su misión y se elimina.</p>',
      apply: function () {
        doMerge('feature/login', 'develop', 'Merge feature/login');
        logCmd('git branch -d feature/login'); closed.add('feature/login');
      }
    },
    {
      t: 'Trabajo en paralelo',
      c: 'Varias features avanzan a la vez sin interferir.',
      html: '<p>Gitflow brilla con varias personas a la vez. <b>feature/cart</b> se desarrolla en paralelo, en su propio carril.</p><p>Mientras alguien termina el login, otra persona construye el carrito.</p>',
      apply: function () {
        addBranch('feature/cart', 'feature', 5, COL.f[1], 'develop');
        doCommit('feature/cart', 'Crea el carrito de compras');
        doCommit('feature/cart', 'Calcula totales');
      }
    },
    {
      t: 'Revisión y merge de cart',
      c: 'Todo cambio entra a develop revisado mediante un PR.',
      html: '<p>Mismo ritual: Pull Request, revisión y <b>merge a develop</b>.</p><p>develop acumula funcionalidades terminadas y verificadas, lista para una versión.</p>',
      apply: function () {
        doMerge('feature/cart', 'develop', 'Merge feature/cart');
        logCmd('git branch -d feature/cart'); closed.add('feature/cart');
      }
    },
    {
      t: 'Preparar una versión',
      c: 'La rama release prepara y pule una versión concreta.',
      html: '<p>Cuando develop tiene suficiente, se crea una rama <b>release</b> desde develop.</p><p>Esta rama <b>congela el alcance</b>: a partir de aquí solo se corrigen detalles, no se añaden funciones.</p>',
      apply: function () {
        addBranch('release/1.0.0', 'release', 2, COL.release, 'develop');
        doCommit('release/1.0.0', 'Prepara la versión 1.0.0');
      }
    },
    {
      t: 'Estabilizar la release',
      c: 'La release se estabiliza sin frenar el resto del trabajo.',
      html: '<p>En la release se hacen los <b>últimos ajustes</b>: QA, textos, número de versión, bugs menores.</p><p>Mientras tanto, develop queda libre para seguir avanzando.</p>',
      apply: function () { doCommit('release/1.0.0', 'Ajustes finales de QA'); }
    },
    {
      t: 'Publicar en producción',
      c: 'Un tag es una marca permanente de una versión publicada.',
      html: '<p>La release se fusiona en <b>main</b> y se marca con un <b>tag</b> (<code>v1.0.0</code>).</p><p>Ese tag registra para siempre qué código se publicó. ¡La versión 1.0.0 ya está en producción!</p>',
      apply: function () { doMerge('release/1.0.0', 'main', 'Merge release/1.0.0', 'v1.0.0'); }
    },
    {
      t: 'Devolver los cambios a develop',
      c: 'Lo corregido en la release vuelve a develop.',
      html: '<p>La release también se fusiona <b>de vuelta en develop</b>, para que las correcciones de la estabilización no se pierdan.</p><p>Después, la rama release se elimina.</p>',
      apply: function () {
        doMerge('release/1.0.0', 'develop', 'Merge release/1.0.0');
        logCmd('git branch -d release/1.0.0'); closed.add('release/1.0.0');
      }
    },
    {
      t: '¡Bug en producción!',
      c: 'Un hotfix nace de main para resolver una urgencia.',
      html: '<p>Aparece un <b>fallo crítico en producción</b>. No se puede esperar al próximo ciclo.</p><p>Se crea una rama <b>hotfix</b> directamente desde main.</p>',
      apply: function () {
        addBranch('hotfix/1.0.1', 'hotfix', 1, COL.hotfix, 'main');
        doCommit('hotfix/1.0.1', 'Corrige error en el pago');
      }
    },
    {
      t: 'Desplegar el hotfix',
      c: 'El hotfix se publica rápido y genera una versión de parche.',
      html: '<p>El hotfix se fusiona en <b>main</b> y se etiqueta con un nuevo tag (<code>v1.0.1</code>).</p><p>La corrección llega a los usuarios cuanto antes.</p>',
      apply: function () { doMerge('hotfix/1.0.1', 'main', 'Merge hotfix/1.0.1', 'v1.0.1'); }
    },
    {
      t: 'Sincronizar con develop',
      c: 'Todo arreglo urgente se sincroniza también con develop.',
      html: '<p>Igual que la release, el hotfix se fusiona <b>también en develop</b>.</p><p>Así el mismo error no reaparece en futuras versiones.</p>',
      apply: function () {
        doMerge('hotfix/1.0.1', 'develop', 'Merge hotfix/1.0.1');
        logCmd('git branch -d hotfix/1.0.1'); closed.add('hotfix/1.0.1');
      }
    },
    {
      t: 'El ciclo completo',
      c: 'main y develop permanentes; feature, release y hotfix temporales.',
      html: '<p>Esto es <b>Gitflow</b>: dos ramas permanentes y tres tipos de ramas temporales.</p><p>Cada cambio entra <b>ordenado, revisado y trazable</b>. Siempre sabes qué hay en producción y por qué.</p><p>Ahora prueba el <b>Sandbox libre</b> y experimenta tú mismo.</p>',
      apply: function () { }
    }
  ];

  function go(k) {
    closeModal(); hideTip();
    k = Math.max(0, Math.min(STEPS.length - 1, k));
    G = newState(); coBranch = null; closed = new Set(); clearLog();
    for (var i = 0; i <= k; i++)STEPS[i].apply();
    stepIndex = k; render(); renderTut();
    if (STEPS[k].enter) STEPS[k].enter();
  }
  function renderTut() {
    var st = STEPS[stepIndex];
    pane.innerHTML = '<div class="prog"><div class="pf" style="width:'
      + (stepIndex / (STEPS.length - 1) * 100) + '%"></div></div>'
      + '<div class="meta">Paso ' + (stepIndex + 1) + ' de ' + STEPS.length + '</div>'
      + '<h3>' + esc(st.t) + '</h3>'
      + (st.c ? '<div class="concept"><span class="cl">Concepto clave</span>'
        + '<span class="cv">' + st.c + '</span></div>' : '')
      + '<div class="body">' + st.html + '</div>'
      + '<div class="nav"><button class="btn gh" id="prev"'
      + (stepIndex === 0 ? ' disabled' : '') + '>&#8592; Anterior</button>'
      + '<button class="btn pri" id="next">'
      + (stepIndex === STEPS.length - 1 ? '&#8635; Reiniciar' : 'Siguiente &#8594;') + '</button></div>'
      + legendHTML();
    document.getElementById('prev').onclick = function () { go(stepIndex - 1); };
    document.getElementById('next').onclick = function () {
      if (stepIndex >= STEPS.length - 1) { rendered.clear(); go(0); } else go(stepIndex + 1);
    };
  }
  function legendHTML() {
    return '<div class="legend">'
      + '<span class="lg"><span class="dot" style="background:#ffd166"></span><b>main</b></span>'
      + '<span class="lg"><span class="dot" style="background:#22d3ee"></span><b>develop</b></span>'
      + '<span class="lg"><span class="dot" style="background:#a78bfa"></span><b>feature</b></span>'
      + '<span class="lg"><span class="dot" style="background:#fb923c"></span><b>release</b></span>'
      + '<span class="lg"><span class="dot" style="background:#fb7185"></span><b>hotfix</b></span>'
      + '</div>';
  }

  function initBox() {
    G = newState(); coBranch = null; closed = new Set(); prodVersion = [1, 0, 0]; rendered.clear();
    clearLog(); logCmt('Simulación Gitflow — sandbox'); logCmd('git init');
    addBranch('main', 'main', 0, COL.main, null); doCommit('main', 'Initial commit', 'init');
    addBranch('develop', 'develop', 3, COL.develop, 'main');
    doCommit('develop', 'Configura el proyecto');
    render(); renderBox();
  }
  function openBr(type) {
    return Object.keys(G.branches).map(function (k) { return G.branches[k]; })
      .filter(function (b) { return b.type === type && !closed.has(b.name); });
  }
  function nextLane(preferred) {
    var used = {};
    Object.keys(G.branches).forEach(function (k) { used[G.branches[k].lane] = true; });
    if (preferred != null && !used[preferred]) return preferred;
    var l = 4;
    while (used[l]) l++;
    return l;
  }
  function featColor() {
    var used = {};
    Object.keys(G.branches).forEach(function (k) {
      var b = G.branches[k];
      if (b.type === 'feature' && !closed.has(b.name)) used[b.color] = true;
    });
    for (var i = 0; i < COL.f.length; i++) if (!used[COL.f[i]]) return COL.f[i];
    var feats = Object.keys(G.branches).filter(function (k) {
      return G.branches[k].type === 'feature';
    }).length;
    return COL.f[feats % COL.f.length];
  }
  function parseSemver(s) {
    var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }

  function renderBox() {
    var open = ['feature', 'release', 'hotfix'].reduce(function (a, t) {
      return a.concat(openBr(t));
    }, []);
    var none = open.length === 0;
    var opts = open.map(function (b) {
      return '<option value="' + esc(b.name) + '">' + esc(b.name) + '</option>';
    }).join('');
    var hint = none
      ? 'Crea una rama feature, release o hotfix para empezar. En Gitflow nunca se programa directamente sobre main ni develop.'
      : 'Versión en producción: ' + prodVersion.join('.') + '. Selecciona una rama, escribe el mensaje y haz commit.';
    pane.innerHTML = '<h3>Sandbox libre</h3>'
      + '<p class="intro">Construye tu propio flujo: crea las ramas que quieras, escribe tus propios commits y abre Pull Requests. El grafo se actualiza al instante.</p>'
      + '<div class="grp"><label>Rama activa</label>'
      + '<select id="bsel"' + (none ? ' disabled' : '') + '>' + opts + '</select></div>'
      + '<div class="grp"><label>Mensaje del commit</label><div class="row">'
      + '<input type="text" id="bmsg" placeholder="Describe lo que hiciste"'
      + (none ? ' disabled' : '') + ' autocomplete="off" maxlength="80">'
      + '<button class="btn" id="bcommit"' + (none ? ' disabled' : '') + '>+ Commit</button>'
      + '</div></div>'
      + '<div class="grp"><label>Crear una rama nueva</label><div class="g3">'
      + '<button class="btn" id="bfeat">Feature</button>'
      + '<button class="btn" id="brel">Release</button>'
      + '<button class="btn" id="bhot">Hotfix</button></div></div>'
      + '<button class="btn pri wide" id="bpr"' + (none ? ' disabled' : '') + '>Abrir Pull Request</button>'
      + '<div class="hint">' + hint + '</div>'
      + '<button class="btn gh wide" id="breset">&#8635; Reiniciar sandbox</button>'
      + legendHTML();
    var bsel = document.getElementById('bsel');
    var bmsg = document.getElementById('bmsg');
    function commitClick() {
      if (!bsel.value) return;
      var msg = (bmsg.value || '').trim();
      if (!msg) { toast('Escribe un mensaje para el commit.'); bmsg.focus(); return; }
      doCommit(bsel.value, msg);
      bmsg.value = '';
      render(); renderBox();
      var nb = document.getElementById('bsel');
      if (nb) nb.value = G.head;
    }
    document.getElementById('bcommit').onclick = commitClick;
    if (bmsg) bmsg.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commitClick(); }
    });
    document.getElementById('bfeat').onclick = function () { openBranchModal('feature'); };
    document.getElementById('brel').onclick = function () { openBranchModal('release'); };
    document.getElementById('bhot').onclick = function () { openBranchModal('hotfix'); };
    document.getElementById('bpr').onclick = boxPR;
    document.getElementById('breset').onclick = initBox;
  }
  function openBranchModal(type) {
    var prefix = type + '/';
    var color = type === 'feature' ? featColor()
      : type === 'release' ? COL.release : COL.hotfix;
    var fromBranch = type === 'hotfix' ? 'main' : 'develop';
    var defaultSuffix = '';
    if (type === 'release') defaultSuffix = [prodVersion[0], prodVersion[1] + 1, 0].join('.');
    if (type === 'hotfix') defaultSuffix = [prodVersion[0], prodVersion[1], prodVersion[2] + 1].join('.');
    var typeDesc = type === 'feature' ? 'una funcionalidad nueva'
      : type === 'release' ? 'una versión en preparación' : 'un parche urgente';
    showModal('<span class="prbadge">Nueva rama ' + type + '</span>'
      + '<h4>Crea ' + typeDesc + '</h4>'
      + '<p class="pdesc">Escribe el nombre que quieras. La rama empezará con <code>' + prefix + '</code> y nacerá desde <b>' + fromBranch + '</b>.</p>'
      + '<div class="brrow">'
      + '<span class="brpre" style="color:' + color + ';background:' + color + '1f">' + prefix + '</span>'
      + '<input type="text" id="brsuf" autocomplete="off" placeholder="nombre" value="' + esc(defaultSuffix) + '">'
      + '</div>'
      + '<div class="pf-row"><button class="btn gh" data-x="c">Cancelar</button>'
      + '<button class="btn ok" data-x="a">Crear rama</button></div>');
    var input = document.getElementById('brsuf');
    setTimeout(function () { input.focus(); input.select(); }, 30);
    function tryCreate() {
      var raw = (input.value || '').trim().replace(/\s+/g, '-');
      if (raw.indexOf(prefix) === 0) raw = raw.substring(prefix.length);
      raw = raw.replace(/^\/+|\/+$/g, '');
      if (!raw) { toast('Escribe un nombre para la rama.'); input.focus(); return; }
      if (/[~^:?*\[\\]/.test(raw)) { toast('El nombre tiene caracteres no permitidos.'); input.focus(); return; }
      var name = prefix + raw;
      if (G.branches[name]) { toast('Esa rama ya existe.'); input.focus(); return; }
      closeModal();
      createCustomBranch(type, name, color, fromBranch);
    }
    back.querySelector('[data-x="c"]').onclick = closeModal;
    back.querySelector('[data-x="a"]').onclick = tryCreate;
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); tryCreate(); }
    });
  }
  function createCustomBranch(type, name, color, fromBranch) {
    var preferred = type === 'release' ? 2 : type === 'hotfix' ? 1 : null;
    var lane = nextLane(preferred);
    addBranch(name, type, lane, color, fromBranch);
    var suffix = name.split('/').slice(1).join('/');
    G.branches[name].version = parseSemver(suffix);
    var initMsg = type === 'feature' ? 'Inicia ' + suffix
      : type === 'release' ? 'Prepara la versión ' + suffix
        : 'Corrige fallo crítico';
    doCommit(name, initMsg);
    render(); renderBox(); toast('Rama creada: ' + name);
  }
  function boxPR() {
    var open = ['feature', 'release', 'hotfix'].reduce(function (a, t) {
      return a.concat(openBr(t));
    }, []);
    if (!open.length) { toast('Primero crea una feature, release o hotfix.'); return; }
    var list = open.map(function (b) {
      return '<button class="pick" data-b="' + b.name + '">'
        + '<span class="dot" style="background:' + b.color + ';box-shadow:0 0 7px ' + b.color + '"></span>'
        + '<span class="pn" style="color:' + b.color + '">' + b.name + '</span>'
        + '<span class="pt">' + ldesc(b.type) + '</span></button>';
    }).join('');
    showModal('<span class="prbadge">Pull Request</span>'
      + '<h4>¿Qué rama quieres integrar?</h4><div class="picks">' + list + '</div>'
      + '<div class="pf-row"><button class="btn gh" data-x="c">Cancelar</button></div>');
    back.querySelector('[data-x="c"]').onclick = closeModal;
    Array.prototype.forEach.call(back.querySelectorAll('.pick'), function (el) {
      el.onclick = function () {
        var name = el.getAttribute('data-b'), b = G.branches[name];
        if (b.type === 'feature') openPR(name, 'develop', function () { boxMerge(name, b); });
        else openPR(name, 'main + develop', function () { boxMerge(name, b); });
      };
    });
  }
  function boxMerge(name, b) {
    if (b.type === 'feature') {
      doMerge(name, 'develop', 'Merge ' + name);
    } else {
      var suffix = name.split('/').slice(1).join('/');
      var tag = 'v' + suffix;
      doMerge(name, 'main', 'Merge ' + name, tag);
      doMerge(name, 'develop', 'Merge ' + name);
      if (b.version) prodVersion = b.version.slice();
    }
    logCmd('git branch -d ' + name); closed.add(name);
    render(); renderBox(); toast('Pull Request fusionado: ' + name);
  }

  var toastT;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () {
      toastEl.classList.remove('on');
    }, 2500);
  }

  function setMode(m) {
    mode = m; closeModal(); hideTip(); rendered.clear();
    Array.prototype.forEach.call(R.querySelectorAll('.mb'), function (x) {
      x.classList.toggle('on', x.getAttribute('data-m') === m);
    });
    if (m === 'tut') go(0); else initBox();
  }
  Array.prototype.forEach.call(R.querySelectorAll('.mb'), function (b) {
    b.onclick = function () { setMode(b.getAttribute('data-m')); };
  });

  setMode('tut');
})();
