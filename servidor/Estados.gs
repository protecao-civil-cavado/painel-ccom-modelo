/**
 * Estados de prontidão ANEPC/CCOSR partilhados por todos os perfis do painel CCOM.
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". Guarda SÓ os estados (nível de cada dispositivo, origem e validade),
 * nunca o texto nem o PDF do briefing, que continuam apenas no navegador de quem o carregou.
 *   - quem edita o módulo "briefing" (CORMPC) grava e retira os estados;
 *   - quem vê "prontidao" (todos os perfis com esse módulo) lê os estados.
 * Os estados ficam nas Propriedades do script (chave AN_ESTADOS). Não precisa de instalação: basta colar o ficheiro,
 * substituir o Auth.gs pela versão que chama estadosPost_ e criar uma nova versão da implementação.
 */
const AN_NIVEIS = ['N', 'I', 'II', 'III', 'IV', 'X'];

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
    const e = o.estados || {}, disp = {};
    Object.keys(e.disp || {}).forEach(function (k) {
      const v = String(e.disp[k]);
      if (/^[A-Za-z0-9]{2,15}$/.test(k) && AN_NIVEIS.indexOf(v) >= 0) disp[k] = v;
    });
    if (!Object.keys(disp).length) return authJson_({ ok: false, erro: 'Sem estados válidos.' });
    const ate = String(e.ate || '');
    const g = {
      disp: disp,
      est: String(e.est || '').slice(0, 300),
      orig: String(e.orig || '').slice(0, 160),
      ate: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(ate) ? ate.slice(0, 16) : '',
      guardado: new Date().toISOString(),
      por: authQuem_(a)
    };
    p.setProperty('AN_ESTADOS', JSON.stringify(g));
    return authJson_({ ok: true, estados: g });
  }
  return authJson_({ ok: false, erro: 'Ação desconhecida.' });
}
