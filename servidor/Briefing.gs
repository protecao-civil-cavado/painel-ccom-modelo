/**
 * Briefing.gs — Briefing semanal SMPC (reunião semanal do CorMPC com os dirigentes do SMPC,
 * Coordenador Técnico e Encarregado). Guarda as notas de cada briefing, as medidas (com responsável, prazo e estado,
 * que transitam para o briefing seguinte enquanto não estiverem concluídas) e as necessidades identificadas.
 *
 * Perfis: CORMPC e DIRIGENTES (conta nova no Auth.gs). Folha RESERVADA na conta da Proteção Civil.
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "Briefing" e colar este ficheiro. Guardar.
 *   2. Executar instalarBriefing() e aceitar a autorização. O registo mostra o endereço da folha.
 *   3. Auth.gs, em doPost(e), IMEDIATAMENTE ANTES da linha
 *        if (typeof envioPost_ === 'function') return envioPost_(e);
 *      acrescentar:
 *        if (typeof briefingPost_ === 'function') { const q = briefingPost_(o); if (q) return q; }
 *   4. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 */
const BF = {
  NOME: MUN_SIGLA_NOME + ' · Briefing semanal · RESERVADO',
  PROP: 'BF_FOLHA_ID',
  PERFIS: ['CORMPC', 'DIRIGENTES'],
  get RESP() { return MUNICIPIO.unidades; },
  EST_MD: ['Em aberto', 'Em curso', 'Concluída', 'Cancelada'],
  TIPOS_NC: ['Pessoal', 'Viaturas', 'Equipamentos', 'EPI', 'Instalações', 'Formação', 'Outra'],
  PRIO: ['Alta', 'Média', 'Baixa'],
  EST_NC: ['Identificada', 'Pedida', 'Resolvida', 'Sem resposta']
};
const BF_COLS = {
  Briefings: ['seg', 'numero', 'participantes', 'notas', 'estado', 'alterado_por', 'alterado_em'],
  Medidas: ['id', 'seg', 'descricao', 'responsavel', 'prazo', 'estado', 'notas', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em'],
  Necessidades: ['id', 'seg', 'tipo', 'descricao', 'unidade', 'prioridade', 'estado', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em']
};

function instalarBriefing() {
  const p = PropertiesService.getScriptProperties();
  let ss = null, id = p.getProperty(BF.PROP);
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create(BF.NOME); p.setProperty(BF.PROP, ss.getId()); }
  Object.keys(BF_COLS).forEach(function (n, i) {
    let sh = ss.getSheetByName(n);
    if (!sh) sh = i === 0 && ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName(n) : ss.insertSheet(n);
    sh.getRange(1, 1, 1, BF_COLS[n].length).setValues([BF_COLS[n]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), BF_COLS[n].length).setNumberFormat('@');
  });
  Logger.log('Folha do briefing: ' + ss.getUrl());
}

function bfSh_(n) {
  const id = PropertiesService.getScriptProperties().getProperty(BF.PROP);
  if (!id) throw new Error('Folha do briefing por instalar (executar instalarBriefing).');
  return SpreadsheetApp.openById(id).getSheetByName(n);
}
function bfLer_(n) {
  const sh = bfSh_(n), L = sh.getLastRow(), C = BF_COLS[n];
  if (L < 2) return [];
  return sh.getRange(2, 1, L - 1, C.length).getValues().map(function (r, i) {
    const o = { _l: i + 2 }; C.forEach(function (c, j) { o[c] = r[j] === '' ? '' : String(r[j]); }); return o;
  });
}
function bfEscreve_(n, o, linha) {
  const sh = bfSh_(n), C = BF_COLS[n], v = [C.map(function (c) { return o[c] == null ? '' : String(o[c]); })];
  if (linha) sh.getRange(linha, 1, 1, C.length).setValues(v); else sh.appendRow(v[0]);
}
const bfTxt_ = (v, m) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, m);
const bfDia_ = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
const bfAgora_ = () => Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm");
const bfLimpa_ = o => { const x = Object.assign({}, o); delete x._l; return x; };

function briefingPost_(o) {
  if (!/^(bf|md|nc)_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  if (!a.rel) return authJson_({ ok: false, erro: 'sem_acesso' });   // só contas com "Acesso aos relatórios" (Gerir contas)
  try {
    const seg = bfDia_(o.seg), ag = bfAgora_();
    if (o.acao === 'bf_get') {
      if (!seg) return authJson_({ ok: false, erro: 'data' });
      const B = bfLer_('Briefings'), b = B.filter(function (x) { return x.seg === seg; })[0] || null;
      const ant = B.filter(function (x) { return x.seg < seg; }).sort(function (x, y) { return y.seg.localeCompare(x.seg); })[0] || null;
      const M = bfLer_('Medidas').filter(function (x) { return x.seg === seg || (x.seg < seg && ['Concluída', 'Cancelada'].indexOf(x.estado) < 0) || (x.seg < seg && x.alterado_em && x.alterado_em.slice(0, 10) >= seg); });
      const N = bfLer_('Necessidades').filter(function (x) { return x.seg === seg || (x.seg < seg && ['Resolvida'].indexOf(x.estado) < 0); });
      return authJson_({ ok: true, briefing: b ? bfLimpa_(b) : null, anterior: ant ? { seg: ant.seg, numero: ant.numero } : null,
        medidas: M.map(bfLimpa_), necessidades: N.map(bfLimpa_), listas: { resp: BF.RESP, estMd: BF.EST_MD, tiposNc: BF.TIPOS_NC, prio: BF.PRIO, estNc: BF.EST_NC } });
    }
    const lock = LockService.getScriptLock(); lock.waitLock(15000);
    try {
      if (o.acao === 'bf_gravar') {
        if (!seg) return authJson_({ ok: false, erro: 'data' });
        const B = bfLer_('Briefings'), b = B.filter(function (x) { return x.seg === seg; })[0];
        let numero = b ? b.numero : '';
        if (o.fechar && !numero) {
          const ano = seg.slice(0, 4), n = B.filter(function (x) { return x.numero && x.numero.slice(-4) === ano; }).length + 1;
          numero = ('0' + n).slice(-2) + '/' + ano;
        }
        const notas = {}; Object.keys(o.notas || {}).slice(0, 20).forEach(function (k) { notas[bfTxt_(k, 30)] = bfTxt_(o.notas[k], 4000); });
        bfEscreve_('Briefings', { seg: seg, numero: numero, participantes: bfTxt_((o.participantes || []).join('; '), 500), notas: JSON.stringify(notas),
          estado: o.fechar || (b && b.estado === 'Fechado') ? 'Fechado' : 'Em preparação', alterado_por: authQuem_(a), alterado_em: ag }, b ? b._l : null);
        return authJson_({ ok: true, numero: numero });
      }
      if (o.acao === 'md_gravar' || o.acao === 'nc_gravar') {
        const md = o.acao === 'md_gravar', n = md ? 'Medidas' : 'Necessidades', r = o.r || {};
        const L = bfLer_(n), ex = r.id ? L.filter(function (x) { return x.id === String(r.id); })[0] : null;
        const v = md ? { descricao: bfTxt_(r.descricao, 600), responsavel: BF.RESP.indexOf(r.responsavel) >= 0 ? r.responsavel : '', prazo: bfDia_(r.prazo),
                         estado: BF.EST_MD.indexOf(r.estado) >= 0 ? r.estado : 'Em aberto', notas: bfTxt_(r.notas, 600) }
                     : { tipo: BF.TIPOS_NC.indexOf(r.tipo) >= 0 ? r.tipo : 'Outra', descricao: bfTxt_(r.descricao, 600), unidade: bfTxt_(r.unidade, 60),
                         prioridade: BF.PRIO.indexOf(r.prioridade) >= 0 ? r.prioridade : 'Média', estado: BF.EST_NC.indexOf(r.estado) >= 0 ? r.estado : 'Identificada' };
        if (!v.descricao) return authJson_({ ok: false, erro: 'Falta a descrição.' });
        if (ex) { bfEscreve_(n, Object.assign(bfLimpa_(ex), v, { alterado_por: authQuem_(a), alterado_em: ag }), ex._l); return authJson_({ ok: true, id: ex.id }); }
        if (!seg) return authJson_({ ok: false, erro: 'data' });
        const id = (md ? 'MD' : 'NC') + Utilities.formatDate(new Date(), 'Europe/Lisbon', 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
        bfEscreve_(n, Object.assign({ id: id, seg: seg, criado_por: authQuem_(a), criado_em: ag }, v));
        return authJson_({ ok: true, id: id });
      }
      if (o.acao === 'md_apagar' || o.acao === 'nc_apagar') {
        const n = o.acao === 'md_apagar' ? 'Medidas' : 'Necessidades', ex = bfLer_(n).filter(function (x) { return x.id === String(o.id || ''); })[0];
        if (!ex) return authJson_({ ok: false, erro: 'Registo não encontrado.' });
        bfSh_(n).deleteRow(ex._l);
        return authJson_({ ok: true });
      }
    } finally { lock.releaseLock(); }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    return authJson_({ ok: false, erro: 'Erro no servidor: ' + e.message });
  }
}
