/**
 * SUBSTITUI a função historicoGet_ inteira no ficheiro Historico.gs (projeto "Dashboard SMPC").
 *
 * Consulta para os relatórios: GET …/exec?t=<sessão>&acao=hist&de=AAAA-MM-DDTHH:MM&ate=AAAA-MM-DDTHH:MM[&todas=1]
 * Sem "todas": como antes — detalhe só das ocorrências de natureza pública; das restantes, só contagens.
 * Com "todas=1" (pedido apenas pelos relatórios): detalhe de TODAS, incluindo doença súbita, trauma, etc.
 *   Nessas vai só o que a folha já guarda (natureza, entidade, estado, freguesia, meios, operacionais),
 *   sem localização, marcadas com reservada: true. Nunca moradas, nomes, contactos nem vítimas.
 */
function historicoGet_(e, sessao) {
  if (HIST.PERFIS.indexOf(String(sessao && sessao.id || '').toUpperCase()) < 0) return authJson_({ erro: 'sem_acesso' });
  var p = (e && e.parameter) || {};
  var todas = p.todas === '1';
  var re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!re.test(p.de || '') || !re.test(p.ate || '') || p.de >= p.ate) return authJson_({ erro: 'periodo' });
  var dias = (new Date(p.ate + ':00Z') - new Date(p.de + ':00Z')) / 864e5;
  if (dias > HIST.MAX_DIAS) return authJson_({ erro: 'periodo' });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty(HIST.PROP_ID)) return authJson_({ ok: true, hist: true, instalado: false, desde: null, total: 0, detalhe: [], outras: { total: 0, porFreguesia: {} } });
  var sh = histFolha_().getSheetByName(HIST.FOLHA);
  var n = sh.getLastRow() - 1;
  var L = n > 0 ? sh.getRange(2, 1, n, HIST.COLS.length).getValues() : [];
  var desde = null, det = [], out = { total: 0, porFreguesia: {} }, total = 0;
  var num = function (x) { return x === '' || x == null ? null : +x; };
  L.forEach(function (r) {
    var d = String(r[1]).slice(0, 16), pr = String(r[14]).slice(0, 16);
    var ini = d < pr ? d : pr;
    if (!desde || ini < desde) desde = ini;
    if (d < p.de || d > p.ate) return;
    total++;
    var pub = +r[13] === 1;
    if (pub || todas) {
      det.push({ id: String(r[0]), data: String(r[1]), natureza: r[2], codigo: r[3], entidadeNome: r[4], estado: r[5],
        freguesia: r[6], lat: pub ? num(r[7]) : null, lon: pub ? num(r[8]) : null, operacionais: num(r[9]), meios: num(r[10]),
        entidades: num(r[11]), listaEntidades: String(r[12] || ''), reservada: !pub });
    } else {
      out.total++;
      var f = r[6] || '(sem freguesia)';
      out.porFreguesia[f] = (out.porFreguesia[f] || 0) + 1;
    }
  });
  return authJson_({ ok: true, hist: true, instalado: true, todas: todas, de: p.de, ate: p.ate, desde: desde, total: total, detalhe: det, outras: out });
}
