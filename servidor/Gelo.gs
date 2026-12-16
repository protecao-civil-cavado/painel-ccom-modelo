/**
 * Gelo.gs — pontos críticos de gelo nas vias (painel CCOM, quadro "Gelo nas vias" e camada do mapa).
 *
 * Registo dos pontos: o CorMPC e o SMPC criam, alteram e apagam no painel. Os outros perfis só veem os pontos
 * (sem o email da Junta). Dados na folha RESERVADA das Situações (separadores PontosGelo e AvisosGelo).
 *
 * Avisos por email (acionador horário verificarGelo): avalia a noite seguinte (18 h às 11 h) em cada ponto,
 * com a previsão horária do Open-Meteo no ponto e os avisos de tempo frio e neve do IPMA para o distrito.
 *   Vigilância → aviso à Junta de Freguesia do ponto (por defeito enviado no painel, botão "Enviar aviso às Juntas", com o texto
 *                e os destinatários editáveis; o acionador só avisa o CorMPC. Com GELO_JUNTAS_AUTO = "sim" o envio é automático).
 *   Alerta     → aviso à Junta e ao SMPC.
 *   Prontidão  → aviso à Junta e ao SMPC, com as medidas previstas (espalhamento de sal, sinalização ou corte de via) A CONFIRMAR
 *                pelo CorMPC. O pedido à Divisão de Vias e Passeios não sai automaticamente: fica como rascunho no painel
 *                ("Enviar aviso às Juntas"), para enviar depois de validado.
 * Um ponto só conta como avisado depois de os emails terem saído; se o envio falhar, volta a tentar na hora seguinte.
 * Os avisos em modo de teste têm um controlo próprio e não impedem os avisos reais.
 * Para a noite seguinte, os avisos saem a partir das 14h; durante a noite só sai novo aviso se o nível subir.
 * Cada ponto recebe no máximo um aviso por nível e por noite.
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "Gelo" e colar este ficheiro. Guardar.
 *   2. Executar instalarGelo(): cria os separadores (e os pontos de GELO_INI, se houver) e o acionador horário.
 *   3. Auth.gs, em doPost(e), junto das outras linhas do mesmo género, acrescentar:
 *        if (typeof geloPost_ === 'function') { const q = geloPost_(o); if (q) return q; }
 *   4. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 *   5. Propriedades do script:
 *        GELO_SMPC_EMAILS = endereços do SMPC (separados por vírgulas)
 *        GELO_DVP_EMAILS  = endereços da Divisão de Vias e Passeios
 *        GELO_CC          = endereço do CorMPC (recebe cópia de tudo)
 *        GELO_CONTACTO    = linha de contacto do SMPC a pôr no fim dos emails (opcional)
 *        GELO_JUNTAS_AUTO = "sim" só se quiser o envio automático às Juntas (por defeito é feito no painel)
 *        GELO_ENVIO       = "real" (envio aos destinatários), "teste" (tudo só para GELO_CC, com a indicação de a quem seria
 *                           enviado) ou "desativado". Sem esta propriedade, ou com outro valor, NADA é enviado.
 *   6. Em cada ponto, preencher no painel o email da Junta de Freguesia.
 */
const GELO_CFG = {
  VER: ['CORMPC', 'SMPC', 'DIRIGENTES'],
  EDITAR: ['CORMPC', 'SMPC'],
  LIM: { vig: 2, ale: 0, molhT: 3.5, molhCh: 5, aleMolhT: 2, aleMolhCh: 1, neveAle: 0.1, nevePro: 1 },
  HORA_AVISO: 14,
  NIVEIS: ['Monitorização', 'Vigilância', 'Alerta', 'Prontidão']
};
const GELO_COLS = ['id', 'nome', 'freguesia', 'lat', 'lon', 'junta_email', 'obs', 'ativo', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em'];
const GELO_AV_COLS = ['data', 'noite', 'ponto', 'nivel', 'destinatarios', 'modo'];
const GELO_AUD_COLS = ['data', 'utilizador', 'perfil', 'operacao', 'ponto', 'antes', 'depois'];
/** Modo de envio: só "real" e "teste" enviam; qualquer outro valor (ou nenhum) não envia. */
function geloModo_() { const m = String(PropertiesService.getScriptProperties().getProperty('GELO_ENVIO') || '').trim().toLowerCase(); return m === 'real' || m === 'teste' ? m : 'desativado'; }
/** Registo de auditoria de cada alteração aos pontos (separador AuditoriaGelo, criado quando é preciso). */
function geloAuditar_(a, op, id, antes, depois) {
  const ssId = PropertiesService.getScriptProperties().getProperty('SI_FOLHA_ID'), ss = SpreadsheetApp.openById(ssId);
  let sh = ss.getSheetByName('AuditoriaGelo');
  if (!sh) { sh = ss.insertSheet('AuditoriaGelo'); sh.getRange(1, 1, 1, GELO_AUD_COLS.length).setValues([GELO_AUD_COLS]).setFontWeight('bold'); sh.setFrozenRows(1); }
  sh.appendRow([geloAgora_(), authQuem_(a), String(a.id), op, id, antes ? JSON.stringify(antes) : '', depois ? JSON.stringify(depois) : '']);
}
const GELO_INI = []; // pontos iniciais (opcional): [nome, freguesia, lat, lon, observações]; o normal é registá-los no painel

function instalarGelo() {
  const id = PropertiesService.getScriptProperties().getProperty('SI_FOLHA_ID');
  if (!id) throw new Error('Executar primeiro instalarSituacoes() (os pontos ficam na mesma folha reservada).');
  const ss = SpreadsheetApp.openById(id);
  [['PontosGelo', GELO_COLS], ['AvisosGelo', GELO_AV_COLS]].forEach(function (x) {
    let sh = ss.getSheetByName(x[0]);
    if (!sh) sh = ss.insertSheet(x[0]);
    sh.getRange(1, 1, 1, x[1].length).setValues([x[1]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), x[1].length).setNumberFormat('@');
  });
  const sh = ss.getSheetByName('PontosGelo');
  if (sh.getLastRow() < 2 && GELO_INI.length) {
    const ag = geloAgora_();
    sh.getRange(2, 1, GELO_INI.length, GELO_COLS.length).setValues(GELO_INI.map(function (p, i) {
      return ['GE' + (i + 1), p[0], p[1], String(p[2]), String(p[3]), '', p[4], 'sim', 'INSTALACAO', ag, '', ''];
    }));
  }
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'verificarGelo'; }))
    ScriptApp.newTrigger('verificarGelo').timeBased().everyHours(1).create();
  const p = PropertiesService.getScriptProperties();
  ['GELO_SMPC_EMAILS', 'GELO_DVP_EMAILS', 'GELO_CC'].forEach(function (k) { if (!p.getProperty(k)) Logger.log('Atenção: falta a propriedade ' + k + '.'); });
  Logger.log('Modo de envio: ' + { real: 'REAL', teste: 'TESTE (só GELO_CC)', desativado: 'DESATIVADO (definir GELO_ENVIO = real ou teste)' }[geloModo_()]);
  Logger.log('Folha: ' + ss.getUrl());
}

function geloAba_(nome) {
  const id = PropertiesService.getScriptProperties().getProperty('SI_FOLHA_ID');
  if (!id) throw new Error('Pontos de gelo por instalar (executar instalarGelo).');
  const sh = SpreadsheetApp.openById(id).getSheetByName(nome);
  if (!sh) throw new Error('Pontos de gelo por instalar (executar instalarGelo).');
  return sh;
}
function geloAgora_() { return Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm"); }
function geloLer_() {
  const v = geloAba_('PontosGelo').getDataRange().getValues(), C = v[0];
  return v.slice(1).filter(function (r) { return r[0]; }).map(function (r) {
    const o = {}; C.forEach(function (c, i) { o[c] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm") : String(r[i]); });
    o.lat = Number(o.lat); o.lon = Number(o.lon); o.apagado = o.ativo === 'apagado'; o.ativo = o.ativo !== 'não' && !o.apagado; return o;
  }).filter(function (o) { return !o.apagado; });
}
function geloTxt_(v, n) { return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, n); }
function geloNum_(v, a, b) { const x = Number(String(v).replace(',', '.')); if (!isFinite(x) || x < a || x > b) throw new Error('Coordenadas inválidas.'); return String(Math.round(x * 1e5) / 1e5); }
function geloEmails_(v) {
  const L = String(v || '').split(/[,;\s]+/).filter(Boolean);
  L.forEach(function (e) { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Email inválido: ' + e); });
  return L.join(', ');
}

function geloPost_(o) {
  if (!/^gelo_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  const perfil = String(a.id).toUpperCase(), edita = GELO_CFG.EDITAR.indexOf(perfil) >= 0 || !!a.admin;
  try {
    if (o.acao === 'gelo_lista') {
      return authJson_({ ok: true, edita: edita, lim: GELO_CFG.LIM, modo: geloModo_(),
        pontos: geloLer_().map(function (p) { if (!edita) delete p.junta_email; return p; }) });
    }
    if (!edita) return authJson_({ ok: false, erro: 'Este perfil só pode consultar.' });
    if (o.acao === 'gelo_testar') return authJson_({ ok: true, avaliacao: geloAvaliar_(new Date(), true) });
    if (o.acao === 'gelo_rascunhos') { // emails às Juntas para a próxima noite, para rever no painel
      const A = geloAvaliar_(new Date(), false), R = (A._R || []).filter(function (r) { return o.todos ? true : r.n >= 1; });
      const pp = PropertiesService.getScriptProperties();
      return authJson_({ ok: true, noite: A.noite.nome, cc: pp.getProperty('GELO_CC') || '', rascunhos: geloRascunhosJuntas_(A, R).concat(o.todos ? [] : [geloRascunhoDvp_(A, R)].filter(Boolean)), modo: geloModo_(), ipmaFalha: !!(A.ipma && A.ipma.falha),
        juntas: geloLer_().filter(function (p) { return p.junta_email; }).map(function (p) { return { freguesia: p.freguesia, email: p.junta_email }; }) });
    }
    if (o.acao === 'gelo_enviar') { // envio manual a partir do painel (texto revisto pelo CorMPC/SMPC)
      const m = o.m || {}, para = geloEmails_(m.para), cc = geloEmails_(m.cc);
      const assunto = geloTxt_(m.assunto, 200), corpo = String(m.corpo || '').slice(0, 20000);
      if (!para) throw new Error('Falta o destinatário.');
      if (!assunto || !corpo.trim()) throw new Error('Faltam o assunto ou o texto.');
      if (para.split(',').length + (cc ? cc.split(',').length : 0) > 30) throw new Error('Demasiados destinatários (máximo 30).');
      const modo = geloModo_(), ccTeste = PropertiesService.getScriptProperties().getProperty('GELO_CC') || '';
      if (modo === 'desativado') throw new Error('Envio desativado no servidor (propriedade GELO_ENVIO por definir). Nada foi enviado.');
      if (modo === 'teste' && !ccTeste) throw new Error('Modo de teste sem endereço de teste (GELO_CC). Nada foi enviado.');
      // em modo de teste os destinatários são sempre substituídos pelo endereço de teste, seja o que for que o painel envie
      const opc = modo === 'real' ? { to: para, subject: assunto, body: corpo, name: MUN_PC }
        : { to: ccTeste, subject: '[TESTE] ' + assunto, body: '[TESTE · seria enviado a: ' + para + (cc ? ' · cc ' + cc : '') + ']\n\n' + corpo, name: MUN_PC };
      if (cc && modo === 'real') opc.cc = cc;
      MailApp.sendEmail(opc);
      geloAba_('AvisosGelo').appendRow([geloAgora_(), geloTxt_(m.noite, 60), geloTxt_((m.nomes || []).join('; '), 300), 'envio manual', modo === 'real' ? para + (cc ? ' · cc ' + cc : '') : ccTeste + ' (teste)', 'manual ' + modo + ' (' + authQuem_(a) + ')']);
      return authJson_({ ok: true, modo: modo, restantes: MailApp.getRemainingDailyQuota() });
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sh = geloAba_('PontosGelo'), v = sh.getDataRange().getValues(), r = o.r || {};
      const linha = function (id) { for (let i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 1; return 0; };
      if (o.acao === 'gelo_gravar') {
        const x = { nome: geloTxt_(r.nome, 120), freguesia: geloTxt_(r.freguesia, 120), lat: geloNum_(r.lat, 41.3, 41.8), lon: geloNum_(r.lon, -8.7, -8.2),
          junta_email: geloEmails_(r.junta_email), obs: geloTxt_(r.obs, 300), ativo: r.ativo === false ? 'não' : 'sim' };
        if (!x.nome) throw new Error('Falta o nome do ponto.');
        const ag = geloAgora_(), quem = authQuem_(a);
        let n = r.id ? linha(r.id) : 0, id = r.id;
        if (n && String(v[n - 1][7]) === 'apagado') n = 0;
        if (n) {
          const at = v[n - 1], antes = {}; GELO_COLS.forEach(function (c, i) { antes[c] = String(at[i]); });
          sh.getRange(n, 1, 1, GELO_COLS.length).setValues([[at[0], x.nome, x.freguesia, x.lat, x.lon, x.junta_email, x.obs, x.ativo, at[8], at[9], quem, ag]]);
          geloAuditar_(a, 'alterar', at[0], antes, x);
        } else {
          id = 'GE' + Date.now().toString(36).toUpperCase();
          sh.appendRow([id, x.nome, x.freguesia, x.lat, x.lon, x.junta_email, x.obs, x.ativo, quem, ag, '', '']);
          geloAuditar_(a, 'criar', id, null, x);
        }
        return authJson_({ ok: true, id: id });
      }
      if (o.acao === 'gelo_apagar') {
        const n = linha(o.id);
        if (!n || String(v[n - 1][7]) === 'apagado') return authJson_({ ok: false, erro: 'Ponto não encontrado.' });
        // eliminação lógica: o ponto fica na folha, marcado como apagado, e deixa de contar para os avisos
        const at = v[n - 1], antes = {}; GELO_COLS.forEach(function (c, i) { antes[c] = String(at[i]); });
        sh.getRange(n, 8).setValue('apagado'); sh.getRange(n, 11, 1, 2).setValues([[authQuem_(a), geloAgora_()]]);
        geloAuditar_(a, 'apagar', at[0], antes, { motivo: geloTxt_(o.motivo, 200) });
        return authJson_({ ok: true });
      }
    } finally { lock.releaseLock(); }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) { return authJson_({ ok: false, erro: e.message }); }
}

/* ---------- Avaliação ---------- */
function geloNivel_(tmin, ch, neve) {
  const L = GELO_CFG.LIM; let n = 0;
  if (tmin <= L.vig || (tmin <= L.molhT && ch >= L.molhCh)) n = 1;
  if (tmin <= L.ale || (tmin <= L.aleMolhT && ch >= L.aleMolhCh) || neve >= L.neveAle) n = 2;
  if (neve >= L.nevePro) n = 3;
  return n;
}
function geloNoite_(agora) { // noite a avaliar: a que está a decorrer (antes das 11h) ou a seguinte
  const f = function (d, p) { return Utilities.formatDate(d, 'Europe/Lisbon', p); };
  const h = Number(f(agora, 'H'));
  const dia = h < 11 ? agora : new Date(agora.getTime() + 864e5); // dia em que a noite acaba
  const ant = new Date(dia.getTime() - 864e5);
  return { id: f(dia, 'yyyy-MM-dd'), ini: f(ant, 'yyyy-MM-dd') + 'T18:00', fim: f(dia, 'yyyy-MM-dd') + 'T11:00',
    nome: 'noite de ' + f(ant, 'dd/MM') + ' para ' + f(dia, 'dd/MM'), aDecorrer: h < 11 || h >= 18 };
}
function geloIpma_(ini, fim) { // avisos de tempo frio e neve do IPMA para o distrito que tocam a janela
  try {
    const res = UrlFetchApp.fetch('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json', { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('IPMA ' + res.getResponseCode());
    const j = JSON.parse(res.getContentText());
    if (!Array.isArray(j)) throw new Error('IPMA: resposta inesperada');
    const N = { yellow: 1, orange: 2, red: 3 };
    let n = 0, t = [];
    j.filter(function (w) { return w.idAreaAviso === MUNICIPIO.ipmaArea && /tempo frio|neve/i.test(w.awarenessTypeName) && N[w.awarenessLevelID]; }).forEach(function (w) {
      const a = String(w.startTime).slice(0, 16), b = String(w.endTime).slice(0, 16);
      if (a < fim && b > ini) { n = Math.max(n, N[w.awarenessLevelID]); t.push(w.awarenessTypeName + ' ' + { yellow: 'amarelo', orange: 'laranja', red: 'vermelho' }[w.awarenessLevelID]); }
    });
    return { n: n, txt: t.join(', ') };
  } catch (e) { return { n: 0, txt: '', falha: true }; } // indisponível NÃO é o mesmo que "sem avisos": fica assinalado
}
function geloAvaliar_(agora, semEnvio) {
  const N = geloNoite_(agora), P = geloLer_().filter(function (p) { return p.ativo && isFinite(p.lat) && isFinite(p.lon); });
  if (!P.length) return { noite: N, pontos: [] };
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + P.map(function (p) { return p.lat; }).join(',') + '&longitude=' + P.map(function (p) { return p.lon; }).join(',') +
    '&hourly=temperature_2m,precipitation,snowfall&past_days=1&forecast_days=3&timezone=Europe%2FLisbon';
  let J = JSON.parse(UrlFetchApp.fetch(u, { muteHttpExceptions: true }).getContentText());
  if (!Array.isArray(J)) J = [J];
  const ipma = geloIpma_(N.ini, N.fim);
  const R = P.map(function (p, i) {
    const h = J[i] && J[i].hourly; if (!h) return null;
    let tmin = 1e9, j = -1, neve = 0;
    h.time.forEach(function (t, k) { if (t >= N.ini && t < N.fim) { const x = h.temperature_2m[k]; if (x != null && x < tmin) { tmin = x; j = k; } neve += (h.snowfall && h.snowfall[k]) || 0; } });
    if (j < 0) return null;
    let ch = 0; for (let k = Math.max(0, j - 18); k < j; k++) ch += h.precipitation[k] || 0;
    const n = Math.max(geloNivel_(tmin, ch, neve), ipma.n);
    return { p: p, tmin: Math.round(tmin * 10) / 10, hora: h.time[j].slice(11, 13) + 'h', ch: Math.round(ch), neve: Math.round(neve * 10) / 10, n: n, nome: GELO_CFG.NIVEIS[n] };
  }).filter(Boolean);
  return { noite: N, ipma: ipma, pontos: R.map(function (r) { return { id: r.p.id, nome: r.p.nome, freguesia: r.p.freguesia, junta: !!r.p.junta_email, tmin: r.tmin, hora: r.hora, ch: r.ch, neve: r.neve, nivel: r.n, nomeNivel: r.nome }; }), _R: semEnvio ? undefined : R };
}

/* ---------- Texto dos emails ---------- */
function geloLinha_(r) {
  return '- ' + r.p.nome + (r.p.freguesia ? ' (' + r.p.freguesia + ')' : '') + ': mínima prevista de ' + String(r.tmin).replace('.', ',') + ' °C pelas ' + r.hora +
    (r.ch >= 1 ? ', depois de ' + r.ch + ' mm de chuva' : '') + (r.neve > 0 ? ', com possibilidade de neve' : '');
}
function geloFecho_(A) {
  const contacto = PropertiesService.getScriptProperties().getProperty('GELO_CONTACTO') || '';
  return '\n\nAvaliação do painel CCOM do Serviço Municipal de Proteção Civil ' + MUNICIPIO.de + ' ' + MUNICIPIO.nome + ', a partir da previsão meteorológica para cada local (Open-Meteo)' +
    (A.ipma && A.ipma.n ? ' e dos avisos do IPMA (' + A.ipma.txt + ')' : '') + '.' +
    (A.ipma && A.ipma.falha ? ' ATENÇÃO: não foi possível consultar os avisos do IPMA; a avaliação considera só a previsão e deve ser confirmada em www.ipma.pt.' : '') + ' A temperatura prevista é a do ar; o pavimento pode estar mais frio em noites limpas e sem vento.' +
    (contacto ? '\n\n' + contacto : '');
}
function geloRascunhosJuntas_(A, R) { // um email por Junta (pelo email registado; sem email, agrupa pela freguesia)
  const N = A.noite, fecho = geloFecho_(A), porJunta = {};
  R.forEach(function (r) { const k = r.p.junta_email || '(sem email) ' + (r.p.freguesia || r.p.nome); (porJunta[k] = porJunta[k] || []).push(r); });
  return Object.keys(porJunta).map(function (k) {
    const L = porJunta[k], max = Math.max.apply(null, L.map(function (r) { return r.n; })), sem = /^\(sem email\)/.test(k);
    const prov = max >= 2 ? 'é provável a formação de gelo no pavimento' : 'existe possibilidade de formação de gelo no pavimento';
    return { para: sem ? '' : k, falta: sem ? '(sem email da Junta: ' + k.replace('(sem email) ', '') + ')' : '', freguesia: L[0].p.freguesia || '', nivel: max,
      pontos: L.map(function (r) { return r.p.id; }), nomes: L.map(function (r) { return r.p.nome; }),
      assunto: MUN_PC + ' · Possibilidade de gelo no pavimento · ' + N.nome,
      corpo: 'Exmos. Senhores,\n\nInforma-se que, para a ' + N.nome + ', ' + prov + ' nos seguintes locais da freguesia, identificados pelo SMPC como críticos para a formação de gelo:\n\n' +
        L.map(geloLinha_).join('\n') + '\n\nSolicita-se atenção a estes locais nas primeiras horas da manhã e a comunicação ao Serviço Municipal de Proteção Civil de qualquer situação de gelo no pavimento.' +
        (max >= 3 ? '\n\nEstá previsto o espalhamento de sal pelo SMPC e, se necessário, a sinalização ou corte da via.' : '') + fecho };
  });
}
/** Rascunho do pedido à Divisão de Vias e Passeios (Prontidão). Não sai automaticamente: é revisto e enviado no painel. */
function geloRascunhoDvp_(A, R) {
  const pro = R.filter(function (r) { return r.n >= 3; });
  if (!pro.length) return null;
  const dvp = PropertiesService.getScriptProperties().getProperty('GELO_DVP_EMAILS') || '';
  return { para: dvp, falta: dvp ? '' : '(falta GELO_DVP_EMAILS)', freguesia: 'Divisão de Vias e Passeios', nivel: 3, dvp: true,
    pontos: pro.map(function (r) { return r.p.id; }), nomes: pro.map(function (r) { return r.p.nome; }),
    assunto: MUN_PC + ' · Gelo no pavimento · Sinalização ou corte de via · ' + A.noite.nome,
    corpo: 'Exmos. Senhores,\n\nPara a ' + A.noite.nome + ', é provável a formação de gelo no pavimento nos seguintes locais:\n\n' + pro.map(geloLinha_).join('\n') +
      '\n\nEstá previsto o espalhamento de sal pelo SMPC. Solicita-se a colaboração da Divisão de Vias e Passeios na sinalização ou corte das vias, se necessário, em articulação com o SMPC.' + geloFecho_(A) };
}

/* ---------- Envio ---------- */
function verificarGelo(forcar) {
  forcar = forcar === true;
  const agora = new Date(), h = Number(Utilities.formatDate(agora, 'Europe/Lisbon', 'H'));
  const modo = forcar ? 'teste' : geloModo_();
  if (modo === 'desativado') { console.warn('Gelo: envio desativado (GELO_ENVIO por definir). Nada foi enviado.'); return; }
  const A = geloAvaliar_(agora, false), N = A.noite;
  if (!A._R || !A._R.length) return;
  if (!forcar && !N.aDecorrer && h < GELO_CFG.HORA_AVISO) return; // para a noite seguinte, só a partir das 14h
  const p = PropertiesService.getScriptProperties(), real = modo === 'real', cc = p.getProperty('GELO_CC') || '';
  if (!real && !cc) { console.error('Gelo: modo de teste sem GELO_CC. Nada foi enviado.'); return; }
  // controlo por noite, separado para os modos real e de teste: { pontos: {id: nível avisado}, mails: {chave: true}, falhas: {chave: true} }
  const chave = (real ? 'GELO_ENV_' : 'GELO_ENVT_') + N.id;
  let env = {}; try { env = JSON.parse(p.getProperty(chave) || '{}'); } catch (e) { env = {}; }
  if (!env.pontos) env = { pontos: env, mails: {}, falhas: {} }; // formato antigo: só os níveis por ponto
  env.mails = env.mails || {}; env.falhas = env.falhas || {};
  const novos = A._R.filter(function (r) { return r.n >= 1 && (forcar || r.n > (env.pontos[r.p.id] || 0)); });
  if (forcar && !novos.length) Logger.log('Nenhum ponto acima de Monitorização para a ' + N.nome + '.');
  if (!novos.length) return;
  const smpc = p.getProperty('GELO_SMPC_EMAILS') || '', linha = geloLinha_, fecho = geloFecho_(A);
  const mails = [];
  // 1) Juntas de Freguesia: por defeito o envio é feito no painel, com o texto revisto. O acionador só avisa o CorMPC.
  const J = geloRascunhosJuntas_(A, novos), dvp = geloRascunhoDvp_(A, novos);
  if (p.getProperty('GELO_JUNTAS_AUTO') === 'sim') J.forEach(function (m) { mails.push(m); });
  else mails.push({ para: cc, pontos: novos.map(function (r) { return r.p.id; }), assunto: '[' + MUN_SIGLA_NOME + '] Gelo: enviar aviso às Juntas' + (dvp ? ' e à Divisão de Vias e Passeios' : '') + ' · ' + N.nome,
    corpo: 'Há pontos críticos de gelo com aviso para a ' + N.nome + ':\n\n' + novos.map(function (r) { return linha(r) + ' — ' + r.nome + (r.p.junta_email ? '' : ' (sem email da Junta)'); }).join('\n') +
      '\n\nO aviso às Juntas de Freguesia' + (dvp ? ' e o pedido à Divisão de Vias e Passeios (sinalização ou corte de via) enviam-se' : ' envia-se') +
      ' no painel CCOM: módulo Precipitação, Vento e Vaga de Frio → Gelo nas vias → "Enviar aviso às Juntas", onde o texto e os destinatários podem ser revistos.' + fecho });
  // 2) SMPC: Alerta e Prontidão, com as medidas PREVISTAS, a confirmar pelo CorMPC (o painel não assume compromissos)
  const ale = novos.filter(function (r) { return r.n >= 2; });
  if (ale.length) {
    const pro = ale.filter(function (r) { return r.n >= 3; });
    mails.push({ para: smpc, pontos: ale.map(function (r) { return r.p.id; }), assunto: '[' + MUN_SIGLA_NOME + '] Gelo: ' + (pro.length ? 'PRONTIDÃO' : 'ALERTA') + ' · ' + N.nome,
      corpo: 'Pontos críticos de gelo com nível ' + (pro.length ? 'Prontidão' : 'Alerta') + ' para a ' + N.nome + ':\n\n' +
        ale.map(function (r) { return linha(r) + ' — ' + r.nome; }).join('\n') +
        (pro.length ? '\n\nMEDIDAS PREVISTAS (Prontidão), a confirmar pelo CorMPC: espalhamento de sal pelo SMPC nos pontos acima; sinalização ou corte de via pela Divisão de Vias e Passeios ou pelo SMPC.'
          : '\n\nMEDIDAS PREVISTAS (Alerta), a confirmar pelo CorMPC: avisar as Juntas de Freguesia; preparar sal e meios para a madrugada e confirmar o estado das vias ao início da manhã.') + fecho });
  }
  const reg = geloAba_('AvisosGelo'), ag = geloAgora_(), falhou = {};
  mails.forEach(function (m) {
    const k = m.assunto + '|' + (m.para || '') + '|' + (m.pontos || []).join(',');
    if (!forcar && env.mails[k]) return;                       // já enviado nesta noite
    const dest = real ? [m.para, cc].filter(Boolean).join(', ') : cc;
    const corpo = (real ? '' : '[TESTE · seria enviado a: ' + (m.para || m.falta || '(sem destinatário configurado)') + ']\n\n') + (m.falta && real ? '[' + m.falta + ']\n\n' : '') + m.corpo;
    let erro = '';
    if (!dest) erro = 'sem destinatários';
    else try { MailApp.sendEmail({ to: dest, subject: (real ? '' : '[TESTE] ') + m.assunto, body: corpo }); } catch (e) { erro = e.message; }
    if (erro) {
      (m.pontos || []).forEach(function (id) { falhou[id] = true; });
      console.error('Gelo: falha no envio de "' + m.assunto + '": ' + erro);
      if (!env.falhas[k]) { env.falhas[k] = true; reg.appendRow([ag, N.nome, m.assunto, 'FALHA DE ENVIO', erro, real ? 'real' : 'teste']); }
    } else { env.mails[k] = true; delete env.falhas[k]; }
  });
  if (forcar) { Logger.log('Enviados ' + mails.length + ' email(s) de teste para ' + cc + '.'); return; }
  // um ponto só conta como avisado depois de todos os seus emails terem saído; se algum falhou, tenta outra vez na hora seguinte
  novos.forEach(function (r) {
    if (falhou[r.p.id]) return;
    env.pontos[r.p.id] = r.n;
    reg.appendRow([ag, N.nome, r.p.nome, r.nome, [p.getProperty('GELO_JUNTAS_AUTO') === 'sim' ? (r.p.junta_email || 'sem email da Junta') : 'CorMPC (Junta no painel)', r.n >= 2 ? 'SMPC' : '', r.n >= 3 ? 'DVP (painel)' : ''].filter(Boolean).join(' · '), real ? 'real' : 'teste']);
  });
  p.setProperty(chave, JSON.stringify(env));
  // limpa registos de noites antigas
  const lim = Utilities.formatDate(new Date(agora.getTime() - 3 * 864e5), 'Europe/Lisbon', 'yyyy-MM-dd');
  p.getKeys().filter(function (k) { const m = /^GELO_ENVT?_(\d{4}-\d{2}-\d{2})$/.exec(k); return m && m[1] < lim; }).forEach(function (k) { p.deleteProperty(k); });
}

/** Executar no editor para receber já os emails da próxima noite, em modo de teste (só para GELO_CC), sem esperar pelas 14h
 *  e sem contar como enviados (os avisos normais saem na mesma). */
function testarEnvioGelo() { verificarGelo(true); }

/** Executar no editor para ver a avaliação da noite seguinte em todos os pontos (não envia email). */
function testarGelo() {
  const A = geloAvaliar_(new Date(), true);
  Logger.log(A.noite.nome + (A.ipma && A.ipma.n ? ' · IPMA: ' + A.ipma.txt : ''));
  A.pontos.forEach(function (x) { Logger.log(x.nome + ': ' + x.nomeNivel + ' · mín. ' + x.tmin + ' °C às ' + x.hora + (x.ch ? ' · ' + x.ch + ' mm antes' : '') + (x.junta ? '' : ' · FALTA EMAIL DA JUNTA')); });
}
