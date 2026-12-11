/**
 * Svarh.gs — barragens da bacia do Cávado a partir do SVARH (APA), para o painel CCOM.
 *
 * O Apps Script entra no SVARH com uma conta guardada nas PROPRIEDADES DO SCRIPT (nunca no código):
 *   SVARH_USER  = utilizador do SVARH
 *   SVARH_PASS  = palavra-passe do SVARH (expira a cada 90 dias: quando mudar, atualizar aqui)
 * (Definições do projeto → Propriedades do script → Adicionar propriedade.)
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "Svarh" e colar este ficheiro. Guardar.
 *   2. Criar as duas propriedades acima.
 *   3. Executar testarSvarh() no editor e aceitar a autorização. O registo deve mostrar as 6 barragens.
 *   4. Código.gs, em doGet(e), IMEDIATAMENTE ANTES da linha
 *        if (!authTem_(sessao.id, 'ifprotec')) return authJson_({ erro: 'sem_acesso' });
 *      acrescentar:
 *        if (e.parameter.acao === 'barragens') return svarhGet_(e, sessao);
 *   5. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 *
 * Só se leem os valores das albufeiras (volume, cota, caudais afluente e efluente e os limiares de alerta do próprio SVARH).
 * O resultado fica em cache 10 minutos: o SVARH é consultado no máximo 6 vezes por hora, qualquer que seja o n.º de utilizadores.
 */
var SVARH = {
  BASE: 'https://svarhweb.apambiente.pt',
  BACIA: 4,                       // Cávado
  CACHE_MIN: 10,
  PERFIS_MOD: 'previsao',         // quem vê o módulo "previsao" no painel vê as barragens
  // ordem de montante para jusante (as que podem influenciar o concelho)
  ESTACOES: ['03J/01A', '03J/03A', '03J/04A', '03I/01A', '03H/01A', '04H/01A']
};

function svarhEntrar_() {
  var p = PropertiesService.getScriptProperties();
  var u = p.getProperty('SVARH_USER'), s = p.getProperty('SVARH_PASS');
  if (!u || !s) throw new Error('sem_credenciais');
  // 1) abrir a página de entrada para receber o cookie de sessão; 2) enviar o formulário com esse cookie
  var jar = {};
  var guarda = function (r) {
    var h = r.getAllHeaders(), sc = h['Set-Cookie'] || h['set-cookie'] || [];
    if (!Array.isArray(sc)) sc = [sc];
    sc.forEach(function (c) { var kv = String(c).split(';')[0], i = kv.indexOf('='); if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1); });
  };
  var cookie = function () { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); };
  guarda(UrlFetchApp.fetch(SVARH.BASE + '/login.jsp', { muteHttpExceptions: true, followRedirects: false }));
  var r = UrlFetchApp.fetch(SVARH.BASE + '/login.jsp?login', {
    method: 'post', followRedirects: false, muteHttpExceptions: true, headers: { Cookie: cookie() },
    payload: { username: u, password: s, redir: '/c/basin/?code=' + SVARH.BACIA }
  });
  guarda(r);
  var ck = cookie();
  if (!ck) throw new Error('login_falhou');
  // confirmar que a sessão é válida (com sessão inválida o SVARH devolve a página de entrada, não JSON)
  var t = UrlFetchApp.fetch(SVARH.BASE + '/rest/basinData/stationSummaries/' + SVARH.BACIA, { headers: { Cookie: ck }, muteHttpExceptions: true, followRedirects: false });
  if (t.getResponseCode() !== 200 || String(t.getContentText()).trim().charAt(0) !== '{') throw new Error('login_falhou');
  return { ck: ck, resumo: JSON.parse(t.getContentText()) };
}

function svarhLer_() {
  var cache = CacheService.getScriptCache(), c = cache.get('svarh_cavado');
  if (c) return JSON.parse(c);
  var out;
  try {
    var s = svarhEntrar_();
    var pedidos = SVARH.ESTACOES.map(function (k) {
      return { url: SVARH.BASE + '/rest/basinData/stationValues?code=' + encodeURIComponent(k), headers: { Cookie: s.ck }, muteHttpExceptions: true };
    });
    var resp = UrlFetchApp.fetchAll(pedidos);
    var num = function (x) { return x == null || x === '' ? null : +x; };
    var est = SVARH.ESTACOES.map(function (k, i) {
      var r = s.resumo[k] || {};
      var serie = [];
      try {
        serie = JSON.parse(resp[i].getContentText()).map(function (v) {
          return { ts: v.ts, vol: num(v.reading), afl: num(v.reading2), efl: num(v.reading3) };
        });
      } catch (e) {}
      return {
        codigo: k, nome: String(r.name || k).replace(/^Alb\.\s*/, ''), concelho: r.municipality || '', rio: '',
        ts: r.lastReadingTs || null, vol: num(r.lastReading), afl: num(r.lastReading2), efl: num(r.lastReading3), cota: num(r.lastReading4),
        cor: r.color || null, tendencia: r.trend || null,
        alertaAmareloEfl: num(r.alertYellow3), alertaVermelhoEfl: num(r.alertRed3),
        serie: serie
      };
    });
    out = { ok: true, fonte: 'SVARH (APA)', lido: new Date().toISOString(), estacoes: est };
    cache.put('svarh_cavado', JSON.stringify(out), SVARH.CACHE_MIN * 60);
  } catch (e) {
    var m = String(e && e.message || e);
    out = { ok: false, erro: m === 'sem_credenciais' ? 'sem_credenciais' : m === 'login_falhou' ? 'login_falhou' : 'svarh_indisponivel' };
    cache.put('svarh_cavado', JSON.stringify(out), 120); // não insistir mais do que de 2 em 2 minutos
  }
  return out;
}

/** GET …/exec?t=<sessão>&acao=barragens */
function svarhGet_(e, sessao) {
  if (!authTem_(sessao.id, SVARH.PERFIS_MOD)) return authJson_({ erro: 'sem_acesso' });
  return authJson_(svarhLer_());
}

/** Executar no editor para testar (não mostra credenciais). */
function testarSvarh() {
  CacheService.getScriptCache().remove('svarh_cavado');
  var r = svarhLer_();
  if (!r.ok) { Logger.log('Falhou: ' + r.erro); return; }
  r.estacoes.forEach(function (x) {
    Logger.log(x.nome + ': ' + x.vol + ' % · cota ' + x.cota + ' m · afluente ' + x.afl + ' m3/s · efluente ' + x.efl + ' m3/s · ' + x.serie.length + ' leituras');
  });
}
