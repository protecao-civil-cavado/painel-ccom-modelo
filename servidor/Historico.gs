/**
 * Historico.gs — registo do histórico de ocorrências do Ifprotec numa folha de cálculo Google
 * da conta da Proteção Civil, para os relatórios do painel CCOM (semanal, período e relatório VP).
 *
 * Depende de funções que já existem no projeto:
 *   Código.gs: alertas_(), simplificar_(a) e, se existir, relevante_(o)
 *   Auth.gs:   authJson_(obj)
 *
 * Versão 2 (03-12-2026): guarda também o n.º da ocorrência, a hora de saída (DateExit), a hora de encerramento
 * (primeira leitura com estado encerrado/concluído), os km e, SÓ nas ocorrências do SMPC, o local, a descrição
 * e os trabalhos efetuados (WorkDescription), para o relatório semanal de atividade (VP).
 * Nunca se guardam o requerente (RequestedBy, EntityPeople), o contacto (Contact) nem vítimas/feridos.
 * A consulta acao=hist só devolve os textos com vp=1 (perfis CORMPC e SMPC).
 *
 * Instalação desta versão: apagar todo o conteúdo do ficheiro Historico, colar este, guardar,
 * executar instalarHistorico() uma vez (acrescenta as colunas novas à folha; o acionador mantém-se)
 * e criar uma nova versão da implementação.
 */
var HIST = {
  PROP_ID: 'HIST_FOLHA_ID',       // propriedade do script com o ID da folha
  FOLHA: 'Ocorrencias',
  MINUTOS: 5,                     // intervalo mínimo entre registos (o acionador corre a cada minuto)
  MAX_DIAS: 31,                   // período máximo de uma consulta
  PERFIS: ['CORMPC', 'SMPC', 'DIRIGENTES'],     // só estes perfis consultam o histórico (relatórios e briefing)
  COLS: ['id', 'data', 'natureza', 'codigo', 'entidade', 'estado', 'freguesia', 'lat', 'lon',
         'operacionais', 'meios', 'entidades', 'listaEntidades', 'relevante', 'primeiroRegisto', 'ultimoRegisto',
         'numero', 'saida', 'fecho', 'kms', 'local', 'descricao', 'trabalhos', 'concelho'],
  ENCERRADA: /encerr|conclu|fechad|termin|finaliz/i,   // estados que contam como fim do empenhamento
  SMPC: /^smpc$|prote[cç][aã]o civil/i                  // só nas ocorrências do SMPC se guardam os textos
};

/** Executar UMA vez no editor: cria a folha (ou confirma a existente), acrescenta colunas novas e o acionador. */
function instalarHistorico() {
  var ss = histFolha_();
  Logger.log('Folha do histórico: ' + ss.getUrl());
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'registarHistorico'; });
  if (!existe) ScriptApp.newTrigger('registarHistorico').timeBased().everyMinutes(HIST.MINUTOS).create();
  Logger.log(existe ? 'Acionador registarHistorico já existia.' : 'Acionador registarHistorico criado (a cada ' + HIST.MINUTOS + ' min).');
  registarHistorico(true);
  Logger.log('Registo feito. Linhas: ' + (ss.getSheetByName(HIST.FOLHA).getLastRow() - 1) + ' · colunas: ' + HIST.COLS.length);
}

function histFolha_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(HIST.PROP_ID), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(MUN_SIGLA_NOME + ' · Histórico de ocorrências (Ifprotec) · RESERVADO');
    props.setProperty(HIST.PROP_ID, ss.getId());
  }
  var sh = ss.getSheetByName(HIST.FOLHA);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(HIST.FOLHA);
    sh.getRange(1, 1, 1, HIST.COLS.length).setValues([HIST.COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@');
    sh.getRange('B:B').setNumberFormat('@');
  }
  if (sh.getLastColumn() < HIST.COLS.length) {
    sh.getRange(1, 1, 1, HIST.COLS.length).setValues([HIST.COLS]).setFontWeight('bold');
    sh.getRange(1, 17, sh.getMaxRows(), HIST.COLS.length - 16).setNumberFormat('@');
  }
  return ss;
}

function histNum_(x) {
  if (typeof x === 'number' && isFinite(x)) return x;
  if (Array.isArray(x)) return x.length;
  if (x != null && x !== '' && !isNaN(+x)) return +x;
  return null;
}

/** Nome da entidade num objeto (veículo, operacional, agente), sem nunca ler nomes de pessoas. */
function histNomeEnt_(x) {
  if (!x || typeof x !== 'object') return null;
  for (var k in x) {
    if (!/entit|corpora|agente|agent|organiza|institui/i.test(k)) continue;
    var v = x[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (v && typeof v === 'object') return v.Description || v.Name || v.Acronym || v.Initials || null;
  }
  return null;
}

/**
 * Meios e entidades de uma ocorrência (alerta "em bruto" do Ifprotec).
 * meios = número de veículos (Materials); entidades = n.º de entidades distintas com meios,
 * ou null quando a API não dá essa informação (o painel avisa e aplica só o critério dos meios).
 * Os nomes dos campos devem ser confirmados com verCamposIfprotec().
 */
function meiosEntidades_(a) {
  var nomes = {}, soubeEntidades = false;
  function junta(n) { if (n) { nomes[String(n).trim()] = 1; } }
  // listas de entidades, se existirem
  ['Entities', 'Agents', 'Organizations', 'Corporations', 'InvolvedEntities'].forEach(function (k) {
    var L = a[k];
    if (Array.isArray(L)) {
      soubeEntidades = true;
      L.forEach(function (x) { junta(typeof x === 'string' ? x : (x && (x.Description || x.Name || x.Acronym || histNomeEnt_(x)))); });
    }
  });
  // veículos e operacionais: só se lê a entidade a que pertencem
  ['Materials', 'Humans', 'Resources', 'Means', 'Vehicles'].forEach(function (k) {
    var L = a[k];
    if (Array.isArray(L)) L.forEach(function (x) { var n = histNomeEnt_(x); if (n) { soubeEntidades = true; junta(n); } });
  });
  var lista = Object.keys(nomes).sort();
  return {
    meios: histNum_(a.Materials != null ? a.Materials : (a.Vehicles != null ? a.Vehicles : a.Means)),
    operacionais: histNum_(a.Humans),
    entidades: soubeEntidades ? lista.length : null,
    lista: lista.join('; ')
  };
}

/** Campos da versão 2. Os textos só para ocorrências do SMPC; nunca requerente, contacto ou vítimas. */
function histExtra_(a, s) {
  var t = function (v, m) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim().slice(0, m); };
  var org = a.Organization ? (a.Organization.Initials || a.Organization.Description || '') : (s.entidadeNome || '');
  var smpc = HIST.SMPC.test(String(org).trim()) || HIST.SMPC.test(String(s.entidadeNome || '').trim());
  var dt = function (v) { v = String(v || ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.slice(0, 19) : ''; };
  var est = a.Status ? (a.Status.Description || '') : (s.estado || '');
  return {
    numero: t(a.Number, 40), saida: dt(a.DateExit), kms: histNum_(a.TotalKms),
    encerrada: HIST.ENCERRADA.test(String(est)),
    local: smpc ? t(a.Local, 200) : '', descricao: smpc ? t(a.Description, 600) : '', trabalhos: smpc ? t(a.WorkDescription, 1000) : ''
  };
}

function histId_(a, s) {
  var id = (s && s.id) || a.Id || a.ID || a.AlertId || a.Number || a.Code && a.Code.AlertNumber;
  if (id != null && id !== '') return String(id);
  return [s.data, s.natureza, s.lat, s.lon].join('|');
}

/** Chamado pelo acionador verificarAvisos (a cada minuto); só grava de HIST.MINUTOS em HIST.MINUTOS. */
function registarHistorico(forcar) {
  var cache = CacheService.getScriptCache();
  if (!forcar && cache.get('hist_ultimo')) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return;
  try {
    cache.put('hist_ultimo', '1', HIST.MINUTOS * 60);
    var brutos = alertas_() || [];
    if (!brutos.length) return;
    var sh = histFolha_().getSheetByName(HIST.FOLHA);
    var n = sh.getLastRow() - 1, nc = HIST.COLS.length;
    var linhas = n > 0 ? sh.getRange(2, 1, n, nc).getValues() : [];
    var pos = {};
    linhas.forEach(function (r, i) { pos[String(r[0])] = i; });
    var agora = Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm:ss");
    var novas = [], mudadas = {};
    brutos.forEach(function (a) {
      var s = simplificar_(a);
      if (!s || !s.data) return;
      var rel = (typeof relevante_ === 'function') ? !!relevante_(s) : true;
      var me = meiosEntidades_(a);
      var id = histId_(a, s), ex = histExtra_(a, s);
      var max = function (x, y) { return (x === '' || x == null) ? y : (y == null ? x : Math.max(+x, +y)); };
      var i = pos[id];
      if (i == null) {
        novas.push([id, String(s.data).slice(0, 19), s.natureza || '', s.codigo || '', s.entidadeNome || '', s.estado || '',
          s.freguesia || '', rel ? (s.lat == null ? '' : s.lat) : '', rel ? (s.lon == null ? '' : s.lon) : '',
          me.operacionais == null ? (s.operacionais == null ? '' : histNum_(s.operacionais)) : me.operacionais,
          me.meios == null ? (s.veiculos == null ? '' : histNum_(s.veiculos)) : me.meios,
          me.entidades == null ? '' : me.entidades, me.lista, rel ? 1 : 0, agora, agora,
          ex.numero, ex.saida, '', ex.kms == null ? '' : ex.kms, ex.local, ex.descricao, ex.trabalhos, s.concelho || '']);
        pos[id] = -1;
      } else if (i >= 0) {
        var r = linhas[i];
        var jaEncerrada = HIST.ENCERRADA.test(String(r[5] || ''));   // estado da leitura anterior
        r[5] = s.estado || r[5];
        r[9] = max(r[9], me.operacionais);
        r[10] = max(r[10], me.meios);
        if (me.entidades != null) {
          var l = {};
          String(r[12] || '').split('; ').concat(me.lista.split('; ')).forEach(function (x) { if (x) l[x] = 1; });
          r[12] = Object.keys(l).sort().join('; ');
          r[11] = Object.keys(l).length;
        }
        r[15] = agora;
        while (r.length < nc) r.push('');
        if (ex.numero) r[16] = ex.numero;
        if (ex.saida) r[17] = ex.saida;
        if (ex.encerrada && !jaEncerrada && !r[18]) r[18] = agora;   // passou a encerrada nesta leitura = fim do empenhamento
        if (!ex.encerrada && r[18]) r[18] = '';             // reaberta
        if (ex.kms != null) r[19] = ex.kms;
        if (ex.local) r[20] = ex.local;
        if (ex.descricao) r[21] = ex.descricao;
        if (ex.trabalhos) r[22] = ex.trabalhos;
        if (s.concelho) r[23] = s.concelho;   // para assinalar as ocorrências fora do concelho
        mudadas[i] = 1;
      }
    });
    Object.keys(mudadas).forEach(function (i) { sh.getRange(+i + 2, 1, 1, nc).setValues([linhas[+i]]); });
    if (novas.length) sh.getRange(sh.getLastRow() + 1, 1, novas.length, nc).setValues(novas);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Consulta para os relatórios: GET …/exec?t=<sessão>&acao=hist&de=AAAA-MM-DDTHH:MM&ate=AAAA-MM-DDTHH:MM[&todas=1][&vp=1]
 * Sem "todas": detalhe só das ocorrências de natureza pública; das restantes, só contagens.
 * Com "todas=1": detalhe de todas (sem localização nas não públicas).
 * Com "vp=1": acrescenta local, descrição e trabalhos efetuados (só existem nas do SMPC).
 * Sempre: n.º, saída, encerramento, km e horas de empenhamento (de saída — ou início — até ao encerramento).
 */
function historicoGet_(e, sessao) {
  if (HIST.PERFIS.indexOf(String(sessao && sessao.id || '').toUpperCase()) < 0) return authJson_({ erro: 'sem_acesso' });
  var p = (e && e.parameter) || {};
  var todas = p.todas === '1', vp = p.vp === '1';
  if ((todas || vp) && !sessao.rel) return authJson_({ erro: 'sem_acesso' });   // detalhe completo: só contas com "Acesso aos relatórios"
  var re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!re.test(p.de || '') || !re.test(p.ate || '') || p.de >= p.ate) return authJson_({ erro: 'periodo' });
  var dias = (new Date(p.ate + ':00Z') - new Date(p.de + ':00Z')) / 864e5;
  if (dias > HIST.MAX_DIAS) return authJson_({ erro: 'periodo' });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty(HIST.PROP_ID)) return authJson_({ ok: true, hist: true, instalado: false, desde: null, total: 0, detalhe: [], outras: { total: 0, porFreguesia: {} } });
  var sh = histFolha_().getSheetByName(HIST.FOLHA);
  var n = sh.getLastRow() - 1, nc = HIST.COLS.length;
  var L = n > 0 ? sh.getRange(2, 1, n, nc).getValues() : [];
  var desde = null, det = [], out = { total: 0, porFreguesia: {} }, total = 0;
  var num = function (x) { return x === '' || x == null ? null : +x; };
  var hora = function (x) { x = String(x || ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x) ? x.slice(0, 16) : ''; };
  L.forEach(function (r) {
    var d = String(r[1]).slice(0, 16), pr = String(r[14]).slice(0, 16);
    var ini = d < pr ? d : pr;
    if (!desde || ini < desde) desde = ini;
    if (d < p.de || d > p.ate) return;
    total++;
    var pub = +r[13] === 1;
    if (pub || todas) {
      var saida = hora(r[17]), fecho = hora(r[18]), comeco = saida || hora(r[1]);
      var horas = comeco && fecho && fecho >= comeco ? Math.round((new Date(fecho + ':00Z') - new Date(comeco + ':00Z')) / 36e5 * 10) / 10 : null;
      var o = { id: String(r[0]), data: String(r[1]), natureza: r[2], codigo: r[3], entidadeNome: r[4], estado: r[5],
        freguesia: r[6], lat: pub ? num(r[7]) : null, lon: pub ? num(r[8]) : null, operacionais: num(r[9]), meios: num(r[10]),
        entidades: num(r[11]), listaEntidades: String(r[12] || ''), reservada: !pub,
        numero: String(r[16] || ''), saida: saida, fecho: fecho, kms: num(r[19]), horas: horas, concelho: String(r[23] || '') };
      if (vp) { o.local = String(r[20] || ''); o.descricao = String(r[21] || ''); o.trabalhos = String(r[22] || ''); }
      det.push(o);
    } else {
      out.total++;
      var f = r[6] || '(sem freguesia)';
      out.porFreguesia[f] = (out.porFreguesia[f] || 0) + 1;
    }
  });
  return authJson_({ ok: true, hist: true, instalado: true, versao: 2, todas: todas, de: p.de, ate: p.ate, desde: desde, total: total, detalhe: det, outras: out });
}

/**
 * Executar UMA vez depois de instalar a versão 2: apaga as horas de encerramento gravadas na primeira leitura
 * (ocorrências que já estavam encerradas antes da instalação ficaram com essa hora, o que dava horas a mais).
 */
function corrigirFechosV2() {
  var sh = histFolha_().getSheetByName(HIST.FOLHA), n = sh.getLastRow() - 1;
  if (n < 1) return;
  var L = sh.getRange(2, 19, n, 1).getValues(), f = L.map(function (x) { return String(x[0] || ''); }).filter(String).sort();
  if (!f.length) { Logger.log('Nada a corrigir.'); return; }
  var lim = new Date(new Date(f[0].slice(0, 16) + ':00Z').getTime() + 10 * 60e3).toISOString().slice(0, 16), k = 0;
  L.forEach(function (x) { if (x[0] && String(x[0]).slice(0, 16) <= lim) { x[0] = ''; k++; } });
  sh.getRange(2, 19, n, 1).setValues(L);
  Logger.log('Horas de encerramento apagadas: ' + k + ' (gravadas até ' + lim + ', na primeira leitura da versão 2).');
}

/** Diagnóstico: nomes e tipos dos campos da 1.ª ocorrência devolvida pela API (sem valores). */
function verCamposIfprotec() {
  var L = alertas_() || [];
  Logger.log('Ocorrências devolvidas: ' + L.length);
  if (!L.length) return;
  var out = [];
  (function est(x, pref, nv) {
    if (nv > 3) return;
    Object.keys(x || {}).forEach(function (k) {
      var v = x[k], c = pref ? pref + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) { out.push(c + ' : objeto'); est(v, c, nv + 1); }
      else out.push(c + ' : ' + (Array.isArray(v) ? 'lista[' + v.length + ']' : v === null ? 'null' : typeof v));
    });
  })(L[0], '', 0);
  Logger.log(out.join('\n'));
}

/** Diagnóstico da versão 2: mostra, sem textos, o que ficou guardado nas últimas ocorrências do SMPC. */
function testarHistoricoV2() {
  var sh = histFolha_().getSheetByName(HIST.FOLHA), n = sh.getLastRow() - 1;
  if (n < 1) { Logger.log('Folha vazia.'); return; }
  var L = sh.getRange(Math.max(2, n - 60), 1, Math.min(n, 61), HIST.COLS.length).getValues();
  L.filter(function (r) { return HIST.SMPC.test(String(r[4]).trim()); }).slice(-15).forEach(function (r) {
    Logger.log(r[1] + ' · ' + r[2] + ' · n.º ' + (r[16] || '-') + ' · saída ' + (r[17] || '-') + ' · encerrada ' + (r[18] || '-') +
      ' · local ' + (r[20] ? 'sim' : 'não') + ' · trabalhos ' + (r[22] ? 'sim' : 'não'));
  });
}
