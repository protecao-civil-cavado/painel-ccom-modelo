/**
 * Programacao.gs — registo das atividades programadas do SMPC (painel CCOM, botão "Programação").
 * Alimenta o relatório semanal de atividade (VP): "Serviços programados para a semana seguinte" e os trabalhos realizados.
 *
 * Só os perfis CORMPC e SMPC veem e registam. Os registos ficam numa folha de cálculo RESERVADA na conta da Proteção Civil.
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "Programacao" e colar este ficheiro. Guardar.
 *   2. Executar instalarProgramacao() e aceitar a autorização. O registo mostra o endereço da folha.
 *   3. Auth.gs, em doPost(e), IMEDIATAMENTE ANTES da linha
 *        if (typeof envioPost_ === 'function') return envioPost_(e);
 *      acrescentar:
 *        if (typeof programacaoPost_ === 'function') { const q = programacaoPost_(o); if (q) return q; }
 *   4. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 *
 * Correções em massa podem fazer-se diretamente na folha.
 */
const PG_CFG = {
  NOME_FOLHA: MUN_SIGLA_NOME + ' · Programação de atividades · RESERVADO',
  PROP: 'PG_FOLHA_ID',
  PERFIS: ['CORMPC', 'SMPC', 'DIRIGENTES'],
  DIAS_MAX: 62,
  ESTADOS: ['Programada', 'Realizada', 'Adiada', 'Cancelada'],
  get ORIGENS() { return MUNICIPIO.origens; }
};
const PG_COLS = ['id', 'data', 'hora_ini', 'hora_fim', 'atividade', 'local', 'freguesia', 'equipa', 'viatura', 'meios',
                 'origem', 'estado', 'observacoes', 'criado_por', 'criado_em', 'alterado_por', 'alterado_em'];

function instalarProgramacao() {
  const p = PropertiesService.getScriptProperties();
  let id = p.getProperty(PG_CFG.PROP), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(PG_CFG.NOME_FOLHA);
    p.setProperty(PG_CFG.PROP, ss.getId());
    const sh = ss.getSheets()[0];
    sh.setName('Atividades');
    sh.getRange(1, 1, 1, PG_COLS.length).setValues([PG_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Q').setNumberFormat('@');
    Logger.log('Folha criada: ' + ss.getUrl());
  } else Logger.log('A folha já existia: ' + ss.getUrl());
}

function pgFolha_() {
  const id = PropertiesService.getScriptProperties().getProperty(PG_CFG.PROP);
  if (!id) throw new Error('Folha da programação por instalar (executar instalarProgramacao).');
  return SpreadsheetApp.openById(id).getSheetByName('Atividades');
}
const pgTxt_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const pgData_ = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
const pgHora_ = v => /^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : '';
function pgAgora_() { return Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm"); }
function pgObj_(r) { const o = {}; PG_COLS.forEach(function (c, i) { o[c] = r[i] === '' ? null : String(r[i]); }); o.meios = o.meios == null ? null : Number(o.meios); return o; }

function programacaoPost_(o) {
  if (!/^pg_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  if (PG_CFG.PERFIS.indexOf(String(a.id).toUpperCase()) < 0 && !a.rel) return authJson_({ ok: false, erro: 'sem_acesso' });
  try {
    const sh = pgFolha_();
    if (o.acao === 'pg_lista') {
      const de = pgData_(o.de), ate = pgData_(o.ate);
      if (!de || !ate || de > ate) return authJson_({ ok: false, erro: 'periodo' });
      const n = sh.getLastRow();
      const L = n > 1 ? sh.getRange(2, 1, n - 1, PG_COLS.length).getValues().map(pgObj_) : [];
      return authJson_({ ok: true, origens: PG_CFG.ORIGENS, estados: PG_CFG.ESTADOS,
        atividades: L.filter(function (x) { return x.data && x.data >= de && x.data <= ate; })
          .sort(function (x, y) { return (x.data + (x.hora_ini || '')).localeCompare(y.data + (y.hora_ini || '')); }) });
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const n = sh.getLastRow(), ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues().map(function (x) { return String(x[0]); }) : [];
      if (o.acao === 'pg_apagar') {
        const i = ids.indexOf(String(o.id || ''));
        if (i < 0) return authJson_({ ok: false, erro: 'Atividade não encontrada.' });
        sh.deleteRow(i + 2);
        return authJson_({ ok: true });
      }
      if (o.acao === 'pg_gravar') {
        const r = o.r || {};
        const v = {
          data: pgData_(r.data), hora_ini: pgHora_(r.hora_ini), hora_fim: pgHora_(r.hora_fim),
          atividade: pgTxt_(r.atividade, 200), local: pgTxt_(r.local, 150), freguesia: pgTxt_(r.freguesia, 120),
          equipa: pgTxt_(r.equipa, 40), viatura: pgTxt_(r.viatura, 60),
          meios: r.meios === '' || r.meios == null || isNaN(+r.meios) ? '' : String(Math.max(0, Math.min(99, Math.round(+r.meios)))),
          origem: PG_CFG.ORIGENS.indexOf(r.origem) >= 0 ? r.origem : '',
          estado: PG_CFG.ESTADOS.indexOf(r.estado) >= 0 ? r.estado : 'Programada',
          observacoes: pgTxt_(r.observacoes, 500)
        };
        if (!v.data || !v.atividade) return authJson_({ ok: false, erro: 'Indique pelo menos a data e a atividade.' });
        const ag = pgAgora_();
        const i = r.id ? ids.indexOf(String(r.id)) : -1;
        if (i >= 0) {
          const ant = pgObj_(sh.getRange(i + 2, 1, 1, PG_COLS.length).getValues()[0]);
          const linha = PG_COLS.map(function (c) {
            if (c === 'id' || c === 'criado_por' || c === 'criado_em') return ant[c] || '';
            if (c === 'alterado_por') return authQuem_(a);
            if (c === 'alterado_em') return ag;
            return v[c];
          });
          sh.getRange(i + 2, 1, 1, PG_COLS.length).setValues([linha]);
          return authJson_({ ok: true, id: ant.id });
        }
        const id = 'PG' + Utilities.formatDate(new Date(), 'Europe/Lisbon', 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
        sh.appendRow(PG_COLS.map(function (c) { return c === 'id' ? id : c === 'criado_por' ? authQuem_(a) : c === 'criado_em' ? ag : c === 'alterado_por' || c === 'alterado_em' ? '' : v[c]; }));
        return authJson_({ ok: true, id: id });
      }
    } finally { lock.releaseLock(); }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    return authJson_({ ok: false, erro: 'Erro no servidor: ' + e.message });
  }
}
