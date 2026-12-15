/**
 * Equipas do SMPC no terreno: registo de ocorrências a partir do telemóvel (painel CCOM, conta EQUIPAS).
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC" (junto de Código.gs, Auth.gs, Push.gs, Envio.gs e Historico.gs).
 * Os registos ficam numa folha de cálculo própria, RESERVADA, na conta da Proteção Civil. Nada vai para o GitHub.
 *
 * Quem faz o quê (módulo "equipas" no AUTH_PERFIS do Auth.gs):
 *   - editar 'equipas' (conta EQUIPAS e CORMPC): abre e conclui registos;
 *   - ver 'equipas' (SMPC): vê os registos no mapa do painel, não os altera.
 *
 * Instalação (uma vez):
 *   1) colar este ficheiro num script novo chamado "Equipas";
 *   2) executar "instalarEquipas" (cria a folha e escreve o endereço no registo);
 *   3) fazer as 4 alterações ao Auth.gs indicadas nas instruções e executar "inicializarAcessos"
 *      (cria só a palavra-passe da conta EQUIPAS e mostra-a no registo);
 *   4) Implementar > Gerir implementações > lápis > Nova versão. O endereço /exec não muda.
 *
 * Correções a registos: fazem-se diretamente na folha (o painel lê-a de novo a cada minuto).
 */
const EQ_CFG = {
  NOME_FOLHA: MUN_SIGLA_NOME + ' · Equipas no terreno · RESERVADO',
  PROP: 'EQ_FOLHA_ID',
  // Equipas que se podem registar (siglas; têm de coincidir com EQ_EQUIPAS no index.html). Viaturas: vazia = texto livre.
  EQUIPAS: ['EPC', 'EMIF', 'ERAS1', 'ERAS2', 'ERAS3', 'ERAS4'],
  VIATURAS: [],
  DIAS_MAX: 31,          // período máximo que o painel pode pedir
  DIAS_TERRENO: 1        // a conta das equipas só vê o que está em curso e o concluído nas últimas 24 h
};
const EQ_COLS = ['id', 'equipa', 'viatura', 'lat', 'lon', 'precisao_m', 'descricao', 'inicio', 'estado', 'conclusao',
                 'km_fecho', 'observacoes', 'registado_por', 'registado_em', 'concluido_por', 'concluido_em'];
const EQ_EM_CURSO = 'Em curso', EQ_CONCLUIDA = 'Concluída';

/** Executar UMA vez no editor. Se a folha já existir, não faz nada. */
function instalarEquipas() {
  const p = PropertiesService.getScriptProperties();
  let id = p.getProperty(EQ_CFG.PROP), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(EQ_CFG.NOME_FOLHA);
    p.setProperty(EQ_CFG.PROP, ss.getId());
    const sh = ss.getSheets()[0];
    sh.setName('Registos');
    sh.getRange(1, 1, 1, EQ_COLS.length).setValues([EQ_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:P').setNumberFormat('@'); // tudo como texto: as horas ficam tal como chegam (hora de Portugal)
    Logger.log('Folha criada: ' + ss.getUrl());
  } else {
    Logger.log('A folha já existia: ' + ss.getUrl());
  }
}

function eqFolha_() {
  const id = PropertiesService.getScriptProperties().getProperty(EQ_CFG.PROP);
  if (!id) throw new Error('Folha das equipas por instalar (executar instalarEquipas).');
  return SpreadsheetApp.openById(id).getSheetByName('Registos');
}

const eqTxt_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const eqHora_ = v => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : '';
function eqAgora_() { return Utilities.formatDate(new Date(), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm"); }
function eqPodeEditar_(id) { const p = AUTH_PERFIS[id]; return !!p && p.editar.indexOf('equipas') >= 0; }
function eqLinhaObj_(r) {
  const o = {};
  EQ_COLS.forEach(function (c, i) { o[c] = r[i] === '' ? null : r[i]; });
  ['lat', 'lon', 'precisao_m', 'km_fecho'].forEach(function (c) { o[c] = o[c] == null ? null : Number(o[c]); });
  return o;
}

/**
 * Chamado a partir do doPost (Auth.gs). Devolve null se a ação não for das equipas.
 * Ações: eq_versao (contador de alterações), eq_lista {dias}, eq_abrir {r:{id,equipa,viatura,lat,lon,precisao_m,descricao,inicio}},
 *        eq_fechar {r:{id,conclusao,km_fecho,observacoes}}.
 * O id é gerado no telemóvel: repetir o mesmo pedido (fila sem rede) não cria registos duplicados.
 */
function equipasPost_(o) {
  if (!/^eq_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  if (!authTem_(a.id, 'equipas')) return authJson_({ ok: false, erro: 'sem_acesso' });
  try {
    if (o.acao === 'eq_versao') return authJson_({ ok: true, v: eqVersao_() });
    if (o.acao === 'eq_lista') return authJson_(eqLista_(a, o));
    if (!eqPodeEditar_(a.id)) return authJson_({ ok: false, erro: 'Este perfil só pode ver os registos.' });
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      if (o.acao === 'eq_abrir') return authJson_(eqAbrir_(a, o.r || {}));
      if (o.acao === 'eq_fechar') return authJson_(eqFechar_(a, o.r || {}));
    } finally { lock.releaseLock(); }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    return authJson_({ ok: false, erro: 'Erro no servidor: ' + e.message });
  }
}

/** Contador que muda a cada registo aberto ou concluído: o painel pergunta-o a cada 12 s sem ler a folha. */
function eqVersao_() { return Number(PropertiesService.getScriptProperties().getProperty('EQ_VERSAO') || 0); }
function eqMudou_() { PropertiesService.getScriptProperties().setProperty('EQ_VERSAO', String(Date.now())); }

function eqLista_(a, o) {
  const terreno = !authTem_(a.id, 'mapa');
  const dias = terreno ? EQ_CFG.DIAS_TERRENO : Math.min(EQ_CFG.DIAS_MAX, Math.max(1, Number(o.dias) || 7));
  const lim = Utilities.formatDate(new Date(Date.now() - dias * 864e5), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm");
  const sh = eqFolha_(), n = sh.getLastRow();
  const linhas = n > 1 ? sh.getRange(2, 1, n - 1, EQ_COLS.length).getDisplayValues() : [];
  const reg = linhas.map(eqLinhaObj_).filter(function (r) {
    return r.id && (r.estado === EQ_EM_CURSO || String(r.conclusao || r.inicio || '') >= lim);
  });
  return { ok: true, registos: reg, equipas: EQ_CFG.EQUIPAS, viaturas: EQ_CFG.VIATURAS, dias: dias, atualizado: eqAgora_() };
}

function eqAbrir_(a, r) {
  const id = eqTxt_(r.id, 40);
  if (!/^EQ-[A-Za-z0-9-]{6,36}$/.test(id)) return { ok: false, erro: 'Identificador inválido.' };
  const lat = Number(r.lat), lon = Number(r.lon);
  if (!(lat > 36 && lat < 43 && lon > -10 && lon < -6)) return { ok: false, erro: 'Localização inválida.' };
  const desc = eqTxt_(r.descricao, 300);
  if (desc.length < 3) return { ok: false, erro: 'Falta a descrição.' };
  const equipa = eqTxt_(r.equipa, 60);
  if (!equipa) return { ok: false, erro: 'Falta a equipa.' };
  if (EQ_CFG.EQUIPAS.length && EQ_CFG.EQUIPAS.indexOf(equipa) < 0) return { ok: false, erro: 'Equipa desconhecida: ' + equipa + '.' };
  const sh = eqFolha_(), n = sh.getLastRow();
  if (n > 1 && sh.getRange(2, 1, n - 1, 1).getValues().some(function (x) { return x[0] === id; }))
    return { ok: true, id: id, repetido: true };
  const agora = eqAgora_();
  const prec = Number(r.precisao_m);
  sh.appendRow([id, equipa, eqTxt_(r.viatura, 30), lat.toFixed(6), lon.toFixed(6),
    isFinite(prec) && prec > 0 ? String(Math.round(prec)) : '', desc, eqHora_(r.inicio) || agora, EQ_EM_CURSO,
    '', '', '', authQuem_(a), agora, '', '']);
  eqMudou_();
  return { ok: true, id: id };
}

function eqFechar_(a, r) {
  const id = eqTxt_(r.id, 40);
  const sh = eqFolha_(), n = sh.getLastRow();
  const ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues() : [];
  let lin = -1;
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) { lin = i + 2; break; }
  if (lin < 0) return { ok: false, erro: 'Registo não encontrado.' };
  const c = EQ_COLS.indexOf('estado') + 1;
  if (sh.getRange(lin, c).getValue() === EQ_CONCLUIDA) return { ok: true, id: id, repetido: true };
  const km = String(r.km_fecho == null ? '' : r.km_fecho).replace(',', '.').trim();
  if (km && !(Number(km) >= 0 && Number(km) < 10000000)) return { ok: false, erro: 'Quilómetros inválidos.' };
  const inicio = String(sh.getRange(lin, EQ_COLS.indexOf('inicio') + 1).getDisplayValue());
  let fim = eqHora_(r.conclusao) || eqAgora_();
  if (inicio && fim < inicio) return { ok: false, erro: 'A hora de conclusão é anterior à de início (' + inicio.replace('T', ' ') + ').' };
  sh.getRange(lin, c, 1, 4).setValues([[EQ_CONCLUIDA, fim, km ? String(Math.round(Number(km))) : '', eqTxt_(r.observacoes, 500)]]);
  sh.getRange(lin, EQ_COLS.indexOf('concluido_por') + 1, 1, 2).setValues([[authQuem_(a), eqAgora_()]]);
  eqMudou_();
  return { ok: true, id: id };
}
