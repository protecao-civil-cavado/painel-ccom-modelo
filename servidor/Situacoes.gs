/**
 * Situacoes.gs — situações em acompanhamento pelo SMPC (painel CCOM, botão "Situações").
 * Ex.: movimento de massa, estrutura em risco, muro instável. Cada situação tem ficha, localização (ponto e raio),
 * ações e decisões com prazo, diário de acompanhamento e anexos (relatórios, emails, fotografias).
 * Entra no relatório CCOM semanal, no relatório VP e no briefing semanal.
 *
 * Avisos meteorológicos (só CORMPC e SMPC): cada situação pode ter critérios por nível (chuva prevista em 6 h e 24 h,
 * chuva dos 7 dias anteriores, aviso IPMA de precipitação para o distrito) e as medidas a adotar em cada nível.
 * De hora a hora, verificarSituacoes() avalia a previsão (Open-Meteo, no ponto da situação) e os avisos do IPMA.
 * Quando o nível muda, envia email aos endereços da propriedade SI_EMAILS (separados por vírgulas) e regista no diário.
 * O nível mantém-se durante a chuva e nas horas seguintes indicadas nos critérios ("após a chuva").
 *
 * Acesso: CORMPC e SMPC registam e alteram; DIRIGENTES só veem. Só o CORMPC apaga uma situação inteira.
 * Dados numa folha de cálculo RESERVADA e anexos numa pasta RESERVADA do Drive da conta da Proteção Civil.
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "Situacoes" e colar este ficheiro. Guardar.
 *   2. Executar instalarSituacoes() e aceitar a autorização (pede acesso à folha e ao Drive).
 *      O registo mostra o endereço da folha e da pasta.
 *   3. Auth.gs, em doPost(e), junto das linhas do planeamento e do briefing, acrescentar:
 *        if (typeof situacoesPost_ === 'function') { const q = situacoesPost_(o); if (q) return q; }
 *   4. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 *   5. Propriedades do script: SI_EMAILS = endereços que recebem os avisos (ex.: o do CorMPC e o do SMPC).
 *      instalarSituacoes() cria o acionador horário de verificarSituacoes (pode voltar a correr, não duplica).
 */
const SI_CFG = {
  NOME_FOLHA: MUN_SIGLA_NOME + ' · Situações em acompanhamento · RESERVADO',
  NOME_PASTA: MUN_SIGLA_NOME + ' · Situações em acompanhamento · Anexos · RESERVADO',
  PROP: 'SI_FOLHA_ID',
  PROP_PASTA: 'SI_PASTA_ID',
  VER: ['CORMPC', 'SMPC', 'DIRIGENTES'],
  EDITAR: ['CORMPC', 'SMPC'],
  APAGAR: ['CORMPC'],
  TIPOS: ['Movimento de massa', 'Estrutura em risco de colapso', 'Muro ou talude instável', 'Inundação recorrente',
          'Árvores ou arvoredo em risco', 'Via, ponte ou infraestrutura', 'Área ardida (pós-incêndio)', 'Poluição ou contaminação', 'Outra'],
  RISCOS: ['Baixo', 'Moderado', 'Elevado', 'Muito elevado'],
  ESTADOS: ['Ativa', 'Em monitorização', 'Encerrada'],
  EST_AC: ['Pendente', 'Em curso', 'Concluída', 'Cancelada'],
  TIPOS_AN: ['Relatório', 'Email', 'Fotografia', 'Ofício', 'Outro'],
  MAX_MB: 20
};
const SI_COLS = ['id', 'titulo', 'tipo', 'local', 'freguesia', 'lat', 'lon', 'raio', 'risco', 'estado', 'inicio', 'descricao',
                 'medidas', 'proxima_revisao', 'responsavel', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em',
                 'criterios', 'aviso'];
const SI_AC_COLS = ['id', 'sit', 'descricao', 'responsavel', 'prazo', 'estado', 'obs', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em'];
const SI_DI_COLS = ['id', 'sit', 'data', 'texto', 'autor'];
const SI_AN_COLS = ['id', 'sit', 'nome', 'tipo', 'mime', 'tamanho', 'drive_id', 'descricao', 'data_doc', 'criado_por', 'criado_em'];
const SI_ABAS = { Situacoes: SI_COLS, Acoes: SI_AC_COLS, Diario: SI_DI_COLS, Anexos: SI_AN_COLS };

function instalarSituacoes() {
  const p = PropertiesService.getScriptProperties();
  let ss = null, id = p.getProperty(SI_CFG.PROP);
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create(SI_CFG.NOME_FOLHA); p.setProperty(SI_CFG.PROP, ss.getId()); }
  Object.keys(SI_ABAS).forEach(function (nome, i) {
    let sh = ss.getSheetByName(nome);
    if (!sh) sh = i === 0 && ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName(nome) : ss.insertSheet(nome);
    const C = SI_ABAS[nome];
    sh.getRange(1, 1, 1, C.length).setValues([C]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), C.length).setNumberFormat('@');
  });
  let pasta = null, pid = p.getProperty(SI_CFG.PROP_PASTA);
  if (pid) { try { pasta = DriveApp.getFolderById(pid); } catch (e) { pasta = null; } }
  if (!pasta) { pasta = DriveApp.createFolder(SI_CFG.NOME_PASTA); p.setProperty(SI_CFG.PROP_PASTA, pasta.getId()); }
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'verificarSituacoes'; }))
    ScriptApp.newTrigger('verificarSituacoes').timeBased().everyHours(1).create();
  if (!p.getProperty('SI_EMAILS')) Logger.log('Atenção: falta a propriedade SI_EMAILS (quem recebe os avisos por email).');
  Logger.log('Folha: ' + ss.getUrl());
  Logger.log('Pasta dos anexos: ' + pasta.getUrl());
}

function siAba_(nome) {
  const id = PropertiesService.getScriptProperties().getProperty(SI_CFG.PROP);
  if (!id) throw new Error('Situações por instalar (executar instalarSituacoes).');
  return SpreadsheetApp.openById(id).getSheetByName(nome);
}
function siPasta_() {
  const id = PropertiesService.getScriptProperties().getProperty(SI_CFG.PROP_PASTA);
  if (!id) throw new Error('Pasta dos anexos por instalar (executar instalarSituacoes).');
  return DriveApp.getFolderById(id);
}
const siTxt_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const siData_ = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
const siNum_ = (v, a, b) => v === '' || v == null || isNaN(+v) ? '' : String(Math.max(a, Math.min(b, +v)));
const siEnum_ = (v, L, def) => L.indexOf(v) >= 0 ? v : def;
function siAgora_() { return Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm"); }
function siNovoId_(pref) { return pref + Utilities.formatDate(new Date(), 'Europe/Lisbon', 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10); }
function siLer_(nome) {
  const sh = siAba_(nome), C = SI_ABAS[nome], n = sh.getLastRow();
  return n > 1 ? sh.getRange(2, 1, n - 1, C.length).getValues().map(function (r) {
    const o = {}; C.forEach(function (c, i) { o[c] = siCel_(r[i], c); }); return o;
  }) : [];
}
// células que o Google Sheets transformou em datas (ex.: escritas à mão na folha) voltam ao formato do painel
function siCel_(v, c) {
  if (v === '' || v == null) return null;
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v))
    return Utilities.formatDate(v, 'Europe/Lisbon', /^(data|criado_em|alterado_em)$/.test(c) ? "yyyy-MM-dd'T'HH:mm" : 'yyyy-MM-dd');
  return String(v);
}
function siLinha_(nome, id) {
  const sh = siAba_(nome), n = sh.getLastRow();
  if (n < 2) return -1;
  const ids = sh.getRange(2, 1, n - 1, 1).getValues().map(function (x) { return String(x[0]); });
  const i = ids.indexOf(String(id || ''));
  return i < 0 ? -1 : i + 2;
}
// grava (nova linha ou alteração); v = valores das colunas editáveis
function siGravarLinha_(nome, id, v, quem, pref) {
  const sh = siAba_(nome), C = SI_ABAS[nome], ag = siAgora_(), l = id ? siLinha_(nome, id) : -1;
  if (l > 0) {
    const ant = sh.getRange(l, 1, 1, C.length).getValues()[0];
    const linha = C.map(function (c, i) {
      if (c === 'alterado_por') return quem;
      if (c === 'alterado_em') return ag;
      return c in v ? v[c] : ant[i];
    });
    sh.getRange(l, 1, 1, C.length).setValues([linha]);
    return String(ant[0]);
  }
  const novo = siNovoId_(pref);
  sh.appendRow(C.map(function (c) {
    if (c === 'id') return novo;
    if (c === 'criado_por' || c === 'autor') return c in v && v[c] ? v[c] : quem;
    if (c === 'criado_em') return ag;
    if (c === 'alterado_por' || c === 'alterado_em') return '';
    return c in v ? v[c] : '';
  }));
  return novo;
}
function siApagarLinhas_(nome, filtro) {
  const sh = siAba_(nome), C = SI_ABAS[nome], n = sh.getLastRow();
  if (n < 2) return 0;
  const R = sh.getRange(2, 1, n - 1, C.length).getValues();
  let k = 0;
  for (let i = R.length - 1; i >= 0; i--) {
    const o = {}; C.forEach(function (c, j) { o[c] = String(R[i][j]); });
    if (filtro(o)) { sh.deleteRow(i + 2); k++; }
  }
  return k;
}
function siSubpasta_(sit) {
  const raiz = siPasta_(), it = raiz.getFoldersByName(sit);
  return it.hasNext() ? it.next() : raiz.createFolder(sit);
}

function situacoesPost_(o) {
  if (!/^si_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  const perfil = String(a.id).toUpperCase();
  if (SI_CFG.VER.indexOf(perfil) < 0) return authJson_({ ok: false, erro: 'sem_acesso' });
  const edita = SI_CFG.EDITAR.indexOf(perfil) >= 0;
  try {
    if (o.acao === 'si_lista') {
      return authJson_({ ok: true, edita: edita, apaga: SI_CFG.APAGAR.indexOf(perfil) >= 0,
        cfg: { tipos: SI_CFG.TIPOS, riscos: SI_CFG.RISCOS, estados: SI_CFG.ESTADOS, estAc: SI_CFG.EST_AC, tiposAn: SI_CFG.TIPOS_AN, maxMb: SI_CFG.MAX_MB },
        situacoes: siLer_('Situacoes').map(function (x) { if (!edita) { delete x.criterios; delete x.aviso; } return x; }), acoes: siLer_('Acoes'),
        diario: siLer_('Diario').sort(function (x, y) { return String(y.data).localeCompare(String(x.data)); }),
        anexos: siLer_('Anexos') });
    }
    if (o.acao === 'si_anexo') { // descarregar um anexo (todos os perfis com acesso)
      const L = siLer_('Anexos').filter(function (x) { return x.id === String(o.id || ''); });
      if (!L.length) return authJson_({ ok: false, erro: 'Anexo não encontrado.' });
      const f = DriveApp.getFileById(L[0].drive_id);
      return authJson_({ ok: true, nome: L[0].nome, mime: f.getMimeType(), b64: Utilities.base64Encode(f.getBlob().getBytes()) });
    }
    if (!edita) return authJson_({ ok: false, erro: 'Este perfil só pode consultar.' });
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const r = o.r || {};
      if (o.acao === 'si_gravar') {
        const v = {
          titulo: siTxt_(r.titulo, 150), tipo: siEnum_(r.tipo, SI_CFG.TIPOS, 'Outra'), local: siTxt_(r.local, 200),
          freguesia: siTxt_(r.freguesia, 120), lat: siNum_(r.lat, 40, 43), lon: siNum_(r.lon, -10, -6),
          raio: siNum_(r.raio, 0, 5000), risco: siEnum_(r.risco, SI_CFG.RISCOS, 'Moderado'),
          estado: siEnum_(r.estado, SI_CFG.ESTADOS, 'Ativa'), inicio: siData_(r.inicio), descricao: siTxt_(r.descricao, 3000),
          medidas: siTxt_(r.medidas, 2000), proxima_revisao: siData_(r.proxima_revisao), responsavel: siTxt_(r.responsavel, 120)
        };
        if (r.criterios !== undefined) v.criterios = siCrit_(r.criterios);
        if (!v.titulo) return authJson_({ ok: false, erro: 'Indique o título da situação.' });
        return authJson_({ ok: true, id: siGravarLinha_('Situacoes', r.id, v, authQuem_(a), 'SI') });
      }
      if (o.acao === 'si_avaliar') {
        const r2 = verificarSituacoes(String(o.id || ''));
        return authJson_({ ok: true, resultado: r2 });
      }
      if (o.acao === 'si_apagar') {
        if (SI_CFG.APAGAR.indexOf(perfil) < 0) return authJson_({ ok: false, erro: 'Só o CorMPC pode apagar uma situação. Pode passá-la a "Encerrada".' });
        const id = String(o.id || '');
        if (siLinha_('Situacoes', id) < 0) return authJson_({ ok: false, erro: 'Situação não encontrada.' });
        siLer_('Anexos').filter(function (x) { return x.sit === id; }).forEach(function (x) { try { DriveApp.getFileById(x.drive_id).setTrashed(true); } catch (e) {} });
        ['Acoes', 'Diario', 'Anexos'].forEach(function (nm) { siApagarLinhas_(nm, function (x) { return x.sit === id; }); });
        siApagarLinhas_('Situacoes', function (x) { return x.id === id; });
        return authJson_({ ok: true });
      }
      if (o.acao === 'si_acao') {
        if (siLinha_('Situacoes', r.sit) < 0) return authJson_({ ok: false, erro: 'Situação não encontrada.' });
        const v = { sit: String(r.sit), descricao: siTxt_(r.descricao, 500), responsavel: siTxt_(r.responsavel, 120),
                    prazo: siData_(r.prazo), estado: siEnum_(r.estado, SI_CFG.EST_AC, 'Pendente'), obs: siTxt_(r.obs, 500) };
        if (!v.descricao) return authJson_({ ok: false, erro: 'Descreva a ação ou decisão.' });
        return authJson_({ ok: true, id: siGravarLinha_('Acoes', r.id, v, authQuem_(a), 'AC') });
      }
      if (o.acao === 'si_acao_apagar') {
        return authJson_({ ok: siApagarLinhas_('Acoes', function (x) { return x.id === String(o.id || ''); }) > 0 });
      }
      if (o.acao === 'si_diario') {
        if (siLinha_('Situacoes', r.sit) < 0) return authJson_({ ok: false, erro: 'Situação não encontrada.' });
        const txt = siTxt_(r.texto, 2000);
        if (!txt) return authJson_({ ok: false, erro: 'Escreva o registo.' });
        return authJson_({ ok: true, id: siGravarLinha_('Diario', null, { sit: String(r.sit), data: siAgora_(), texto: txt, autor: authQuem_(a) }, authQuem_(a), 'DI') });
      }
      if (o.acao === 'si_diario_apagar') {
        return authJson_({ ok: siApagarLinhas_('Diario', function (x) { return x.id === String(o.id || '') && (x.autor === authQuem_(a) || x.autor === a.id || perfil === 'CORMPC'); }) > 0 });
      }
      if (o.acao === 'si_carregar') {
        if (siLinha_('Situacoes', r.sit) < 0) return authJson_({ ok: false, erro: 'Situação não encontrada.' });
        const bytes = Utilities.base64Decode(String(r.b64 || ''));
        if (!bytes.length) return authJson_({ ok: false, erro: 'Ficheiro vazio.' });
        if (bytes.length > SI_CFG.MAX_MB * 1048576) return authJson_({ ok: false, erro: 'Ficheiro com mais de ' + SI_CFG.MAX_MB + ' MB.' });
        const nome = siTxt_(r.nome, 180).replace(/[\\/:*?"<>|]/g, '_') || 'anexo';
        const f = siSubpasta_(String(r.sit)).createFile(Utilities.newBlob(bytes, siTxt_(r.mime, 120) || 'application/octet-stream', nome));
        const id = siGravarLinha_('Anexos', null, {
          sit: String(r.sit), nome: nome, tipo: siEnum_(r.tipo, SI_CFG.TIPOS_AN, 'Outro'), mime: f.getMimeType(),
          tamanho: String(bytes.length), drive_id: f.getId(), descricao: siTxt_(r.descricao, 300), data_doc: siData_(r.data_doc)
        }, authQuem_(a), 'AN');
        return authJson_({ ok: true, id: id });
      }
      if (o.acao === 'si_anexo_apagar') {
        const L = siLer_('Anexos').filter(function (x) { return x.id === String(o.id || ''); });
        if (!L.length) return authJson_({ ok: false, erro: 'Anexo não encontrado.' });
        try { DriveApp.getFileById(L[0].drive_id).setTrashed(true); } catch (e) {}
        siApagarLinhas_('Anexos', function (x) { return x.id === L[0].id; });
        return authJson_({ ok: true });
      }
    } finally { lock.releaseLock(); }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    return authJson_({ ok: false, erro: 'Erro no servidor: ' + e.message });
  }
}

/** Executar no editor para confirmar a instalação. */
function testarSituacoes() {
  ['Situacoes', 'Acoes', 'Diario', 'Anexos'].forEach(function (n) { Logger.log(n + ': ' + siLer_(n).length + ' registo(s)'); });
  Logger.log('Pasta dos anexos: ' + siPasta_().getUrl());
}

// ---------------------------------------------------------------------------------------------
// Avisos meteorológicos por situação
const SI_AV_NIVEIS = ['amarelo', 'laranja', 'vermelho'];
function siCrit_(v) { // valida o JSON dos critérios vindo do painel
  let c; try { c = typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}); } catch (e) { return ''; }
  const num = function (x, mx) { return x === '' || x == null || isNaN(+x) ? null : Math.max(0, Math.min(mx, +x)); };
  const out = { ativo: !!c.ativo, pos: num(c.pos, 168) == null ? 48 : num(c.pos, 168), niveis: [] };
  (Array.isArray(c.niveis) ? c.niveis : []).slice(0, 4).forEach(function (n) {
    out.niveis.push({ nome: siTxt_(n.nome, 40) || 'Nível', c6: num(n.c6, 500), c24: num(n.c24, 1000), ant7: num(n.ant7, 2000),
      aviso: SI_AV_NIVEIS.indexOf(n.aviso) >= 0 ? n.aviso : '', medidas: siTxt_(n.medidas, 1500) });
  });
  return JSON.stringify(out);
}
// chuva no ponto: soma máxima em 6 h e 24 h entre (agora - pos) e as próximas 72 h, e chuva dos 7 dias anteriores
function siMet_(lat, lon, pos) {
  const k = 'si_met_' + (+lat).toFixed(3) + '_' + (+lon).toFixed(3) + '_' + pos, c = CacheService.getScriptCache(), g = c.get(k);
  if (g) return JSON.parse(g);
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&hourly=precipitation&past_days=8&forecast_days=4&timezone=Europe%2FLisbon';
  const j = JSON.parse(UrlFetchApp.fetch(u, { muteHttpExceptions: true }).getContentText());
  const T = j.hourly.time, P = j.hourly.precipitation.map(function (x) { return +x || 0; });
  const agora = Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:00");
  let i0 = T.indexOf(agora); if (i0 < 0) i0 = T.filter(function (t) { return t <= agora; }).length - 1;
  const soma = function (a, b) { let x = 0; for (let i = Math.max(0, a); i <= Math.min(P.length - 1, b); i++) x += P[i]; return x; };
  const fim = Math.min(P.length - 1, i0 + 72), ini = Math.max(0, i0 - pos);
  let c6 = 0, c24 = 0, t6 = '', t24 = '', c6f = 0, c24f = 0;
  for (let e = ini; e <= fim; e++) {
    const a6 = soma(e - 5, e), a24 = soma(e - 23, e);
    if (a6 > c6) { c6 = a6; t6 = T[e]; } if (a24 > c24) { c24 = a24; t24 = T[e]; }
    if (e > i0) { c6f = Math.max(c6f, a6); c24f = Math.max(c24f, a24); }
  }
  const r = { c6: Math.round(c6 * 10) / 10, c24: Math.round(c24 * 10) / 10, t6: t6, t24: t24, c6f: Math.round(c6f * 10) / 10, c24f: Math.round(c24f * 10) / 10,
              ant7: Math.round(soma(i0 - 168, i0 - 1) * 10) / 10, c72: Math.round(soma(i0 + 1, i0 + 72) * 10) / 10 };
  c.put(k, JSON.stringify(r), 1500);
  return r;
}
// pior aviso IPMA de precipitação para o distrito, em vigor ou nas próximas 72 h
function siIpma_() {
  const c = CacheService.getScriptCache(), g = c.get('si_ipma');
  if (g) return JSON.parse(g);
  let r = { nivel: '', inicio: '', fim: '' };
  try {
    const res = UrlFetchApp.fetch('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json', { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('IPMA ' + res.getResponseCode());
    const w = JSON.parse(res.getContentText());
    if (!Array.isArray(w)) throw new Error('IPMA: resposta inesperada');
    const lim = new Date(Date.now() + 72 * 3600e3).toISOString(), agora = new Date().toISOString();
    const N = { yellow: 'amarelo', orange: 'laranja', red: 'vermelho' };
    w.filter(function (x) { return x.idAreaAviso === MUNICIPIO.ipmaArea && /precipita/i.test(x.awarenessTypeName || '') && N[x.awarenessLevelID] && x.endTime >= agora && x.startTime <= lim; })
      .forEach(function (x) { const n = N[x.awarenessLevelID]; if (SI_AV_NIVEIS.indexOf(n) > SI_AV_NIVEIS.indexOf(r.nivel)) r = { nivel: n, inicio: x.startTime, fim: x.endTime }; });
  } catch (e) { r.falha = true; return r; } // indisponível NÃO é "sem avisos": fica assinalado e não vai para a cache
  c.put('si_ipma', JSON.stringify(r), 900);
  return r;
}
// avalia uma situação: devolve o nível mais alto cujo critério (qualquer um) é atingido
function siAvaliar_(s) {
  let C; try { C = JSON.parse(s.criterios || '{}'); } catch (e) { C = {}; }
  if (!C.ativo || !C.niveis || !C.niveis.length || !s.lat || !s.lon) return null;
  const m = siMet_(+s.lat, +s.lon, C.pos || 48), av = siIpma_();
  let nivel = -1, motivos = [];
  C.niveis.forEach(function (n, i) {
    const M = [];
    if (n.c6 != null && m.c6 >= n.c6) M.push('chuva em 6 h ' + m.c6 + ' mm (limiar ' + n.c6 + ')');
    if (n.c24 != null && m.c24 >= n.c24) M.push('chuva em 24 h ' + m.c24 + ' mm (limiar ' + n.c24 + ')');
    if (n.ant7 != null && m.ant7 >= n.ant7) M.push('chuva dos 7 dias anteriores ' + m.ant7 + ' mm (limiar ' + n.ant7 + ')');
    if (n.aviso && av.nivel && SI_AV_NIVEIS.indexOf(av.nivel) >= SI_AV_NIVEIS.indexOf(n.aviso)) M.push('aviso ' + av.nivel + ' de precipitação do IPMA');
    if (M.length && i > nivel) { nivel = i; motivos = M; }
  });
  return { nivel: nivel, nome: nivel >= 0 ? C.niveis[nivel].nome : '', medidas: nivel >= 0 ? C.niveis[nivel].medidas : '', motivos: motivos,
           met: m, ipma: av, em: siAgora_() };
}
/** Acionador horário (e "Avaliar agora" no painel). Envia email e regista no diário quando o nível muda. */
function verificarSituacoes(soId) {
  const sh = siAba_('Situacoes'), n = sh.getLastRow(); if (n < 2) return [];
  const iAv = SI_COLS.indexOf('aviso') + 1, out = [];
  siLer_('Situacoes').forEach(function (s, k) {
    if (soId && s.id !== soId) return;
    if (s.estado === 'Encerrada') return;
    let r; try { r = siAvaliar_(s); } catch (e) { out.push({ id: s.id, erro: e.message }); return; }
    if (!r) return;
    let ant = {}; try { ant = JSON.parse(s.aviso || '{}'); } catch (e) {}
    const antN = ant.nivel == null ? -1 : ant.nivel;                       // último nível avaliado
    const notN = ant.notificado == null ? antN : ant.notificado;           // último nível de que se enviou email
    r.notificado = notN;
    if (r.nivel !== notN) {
      // o diário regista a mudança uma vez; o email repete-se de hora a hora até sair, e só então o nível conta como avisado
      const env = siNotificar_(s, r, notN, r.nivel !== antN);
      if (env.ok) { r.notificado = r.nivel; delete r.falha_envio; } else r.falha_envio = env.erro;
    }
    sh.getRange(k + 2, iAv).setValue(JSON.stringify(r));
    out.push({ id: s.id, titulo: s.titulo, nivel: r.nivel, nome: r.nome, falha_envio: r.falha_envio || '' });
  });
  return out;
}
function siNotificar_(s, r, antN, registaDiario) {
  const sobe = r.nivel > antN, fim = r.nivel < 0;
  const tit = fim ? 'Fim do aviso' : (sobe ? 'AVISO' : 'Nível desce') + ': ' + r.nome;
  const txt = [
    'Situação: ' + s.titulo + (s.freguesia ? ' (' + s.freguesia + ')' : ''),
    fim ? 'Os critérios meteorológicos deixaram de ser atingidos (mantém-se a vigilância normal).' : 'Nível: ' + r.nome,
    r.motivos.length ? 'Motivo: ' + r.motivos.join('; ') + '.' : '',
    'Previsão no local: até ' + r.met.c6f + ' mm em 6 h e ' + r.met.c24f + ' mm em 24 h nas próximas 72 h (' + r.met.c72 + ' mm no total); chuva dos 7 dias anteriores: ' + r.met.ant7 + ' mm.',
    r.ipma.nivel ? 'Aviso IPMA de precipitação (distrito): ' + r.ipma.nivel + '.' : '',
    r.ipma.falha ? 'ATENÇÃO: não foi possível consultar os avisos do IPMA; a avaliação considera só a previsão e deve ser confirmada em www.ipma.pt.' : '',
    !fim && r.medidas ? '\nMEDIDAS A ADOTAR:\n' + r.medidas : '',
    '\nAvaliação automática do painel CCOM (' + r.em.replace('T', ' ') + '). Confirmar no local antes de decidir.'
  ].filter(Boolean).join('\n');
  if (registaDiario !== false) siGravarLinha_('Diario', null, { sit: s.id, data: siAgora_(), texto: '[Aviso automático] ' + tit + '. ' + r.motivos.join('; '), autor: 'PAINEL' }, 'PAINEL', 'DI');
  const dest = PropertiesService.getScriptProperties().getProperty('SI_EMAILS');
  if (!dest) { console.error('Situações: falta SI_EMAILS; aviso por enviar: ' + s.titulo); return { ok: false, erro: 'sem destinatários (SI_EMAILS)' }; }
  try { MailApp.sendEmail({ to: dest, subject: '[' + MUN_SIGLA_NOME + '] ' + tit + ' · ' + s.titulo, body: txt }); return { ok: true }; }
  catch (e) { console.error('Situações: falha no envio: ' + e.message); return { ok: false, erro: e.message }; }
}
/** Executar no editor para ver a avaliação de todas as situações ativas (não envia email). */
function testarAvisosSituacoes() {
  siLer_('Situacoes').filter(function (s) { return s.estado !== 'Encerrada'; }).forEach(function (s) {
    const r = siAvaliar_(s);
    Logger.log(s.titulo + ': ' + (r ? (r.nivel >= 0 ? r.nome + ' · ' + r.motivos.join('; ') : 'sem aviso') + ' · ' + JSON.stringify(r.met) + ' · IPMA ' + (r.ipma.nivel || 'sem aviso') : 'sem critérios ativos ou sem ponto no mapa'));
  });
}
