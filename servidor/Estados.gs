/**
 * Estados de prontidão ANEPC partilhados por todos os perfis do painel CCOM: briefing técnico-operacional e
 * comunicado técnico-operacional (CTO), cada um com os seus estados, número, datas, assunto e determinações.
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". Nunca guarda o texto completo nem o PDF dos documentos,
 * que continuam apenas no navegador de quem os carregou.
 *   - quem edita o módulo "briefing" (CORMPC) grava e retira os estados;
 *   - quem vê "prontidao" (todos os perfis com esse módulo) lê os estados.
 * Os estados ficam nas Propriedades do script (chave AN_ESTADOS). Não precisa de instalação: basta colar o ficheiro,
 * substituir o Auth.gs pela versão que chama estadosPost_ e criar uma nova versão da implementação.
 */
const AN_NIVEIS = ['N', 'I', 'II', 'III', 'IV', 'X'];
const AN_DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
function anDisp_(d) {
  const out = {};
  Object.keys(d || {}).forEach(function (k) {
    const v = String(d[k]);
    if (/^[A-Za-z0-9-]{2,15}$/.test(k) && AN_NIVEIS.indexOf(v) >= 0) out[k] = v;
  });
  return out;
}
function anData_(x) { x = String(x || ''); return AN_DATA.test(x) ? x.slice(0, 16) : ''; }
function anDoc_(d) {
  if (!d || typeof d !== 'object') return null;
  return {
    num: String(d.num || '').slice(0, 20),
    emit: anData_(d.emit), desde: anData_(d.desde), ate: anData_(d.ate),
    disp: anDisp_(d.disp),
    resumo: String(d.resumo || '').slice(0, 300),
    det: String(d.det || '').slice(0, 1500)
  };
}

function estadosPost_(o) {
  if (!/^an_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  const p = PropertiesService.getScriptProperties();
  if (o.acao === 'an_get') {
    if (!authTem_(a.id, 'prontidao')) return authJson_({ ok: false, erro: 'sem_acesso' });
    const v = p.getProperty('AN_ESTADOS');
    return authJson_({ ok: true, estados: v ? JSON.parse(v) : null });
  }
  if (AUTH_PERFIS[a.id].editar.indexOf('briefing') < 0) return authJson_({ ok: false, erro: 'Sem permissão para alterar os estados.' });
  if (o.acao === 'an_del') { p.deleteProperty('AN_ESTADOS'); return authJson_({ ok: true }); }
  if (o.acao === 'an_set') {
    const e = o.estados || {}, disp = anDisp_(e.disp);
    const docs = e.docs ? { bto: anDoc_(e.docs.bto), cto: anDoc_(e.docs.cto) } : null;
    if (!Object.keys(disp).length && !(docs && (docs.bto || docs.cto))) return authJson_({ ok: false, erro: 'Sem estados válidos.' });
    const g = {
      disp: disp,
      est: String(e.est || '').slice(0, 300),
      orig: String(e.orig || '').slice(0, 200),
      ate: anData_(e.ate),
      docs: docs,
      guardado: new Date().toISOString(),
      por: authQuem_(a)
    };
    p.setProperty('AN_ESTADOS', JSON.stringify(g));
    return authJson_({ ok: true, estados: g });
  }
  return authJson_({ ok: false, erro: 'Ação desconhecida.' });
}
