/**
 * Previsão do painel CCOM para a aplicação pública Resiliente do município.
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". De hora a hora calcula, com o mesmo método do painel
 * (6 conjuntos de modelos do Open-Meteo, consenso = mediana dos modelos), a previsão para hoje e os 4 dias seguintes
 * e grava-a em previsao.json no repositório da app (MUNICIPIO.appRepo, no Codigo.gs).
 * Só grava quando os valores mudam. A app usa este ficheiro enquanto tiver menos de 8 horas; depois volta ao IPMA.
 *
 * Instalação (uma vez):
 *   1. Definições do projeto (roda dentada) → Propriedades do script → Adicionar propriedade
 *      GH_TOKEN_APP = chave do GitHub com acesso só ao repositório da app e permissão "Contents: Read and write".
 *   2. Executar instalarPrevisaoApp() e autorizar. Cria a tarefa de hora a hora e publica logo a primeira previsão.
 * Para desligar: executar desinstalarPrevisaoApp().
 *
 * Só sai previsão meteorológica (pública). Os níveis de prontidão propostos pelo painel nunca vão para a app.
 */
const PA_CFG = {
  get REPO() { return MUNICIPIO.appRepo; },
  RAMO: 'main',
  FICHEIRO: 'previsao.json',
  PROP_TOKEN: 'GH_TOKEN_APP',
  get LAT() { return MUNICIPIO.centro[0]; }, get LON() { return MUNICIPIO.centro[1]; }, // o mesmo ponto do painel
  TZ: 'Europe/Lisbon',
  DIAS: 5,                             // hoje + 4
  MODELOS: ['ecmwf_ifs025', 'ecmwf_aifs025', 'gfs025', 'icon_seamless_eps', 'ukmo_global_ensemble_20km', 'gem_global'],
  MIN_MODELOS: 3                       // com menos modelos válidos não publica (a app usa o IPMA)
};

/* ---------- cálculo (o mesmo do relatório semanal do painel: rpPrevDiaria) ---------- */
const paMed = v => { const a = v.filter(x => x != null && isFinite(x)).sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : null; };
const paQ = (v, p) => { const a = v.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!a.length) return null; const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const paSoma = v => v.reduce((a, b) => a + b, 0);
const paMembros = (h, v) => Object.keys(h).filter(k => k === v || k.indexOf(v + '_member') === 0).map(k => h[k]);
function paDia_(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

function paCalcular_() {
  const agora = Utilities.formatDate(new Date(), PA_CFG.TZ, "yyyy-MM-dd'T'HH:00"), hoje = agora.slice(0, 10);
  const dias = [];
  for (let i = 0; i < PA_CFG.DIAS; i++) { const d = paDia_(hoje, i); dias.push({ data: d, ini: i ? d + 'T00:00' : agora, fim: paDia_(d, 1) + 'T00:00' }); }
  const pedidos = PA_CFG.MODELOS.map(m => ({
    url: 'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=' + PA_CFG.LAT + '&longitude=' + PA_CFG.LON +
      '&hourly=precipitation,wind_gusts_10m,temperature_2m,cloud_cover&forecast_days=' + (PA_CFG.DIAS + 1) +
      '&timezone=' + encodeURIComponent(PA_CFG.TZ) + '&models=' + m,
    muteHttpExceptions: true
  }));
  const resp = UrlFetchApp.fetchAll(pedidos), res = {};
  resp.forEach((r, j) => {
    try {
      if (r.getResponseCode() !== 200) return;
      const h = JSON.parse(r.getContentText()).hourly, t = h.time;
      const pr = paMembros(h, 'precipitation'), ga = paMembros(h, 'wind_gusts_10m'), te = paMembros(h, 'temperature_2m'), nu = paMembros(h, 'cloud_cover');
      res[PA_CFG.MODELOS[j]] = dias.map(D => {
        const idx = []; t.forEach((x, i) => { if (x >= D.ini && x < D.fim) idx.push(i); });
        const esp = Math.round((new Date(D.fim + ':00Z') - new Date(D.ini + ':00Z')) / 36e5);
        if (idx.length < esp) return null;
        const V = s => idx.map(i => s[i]).filter(x => x != null), ok = s => V(s).length >= Math.ceil(esp / 3);   // aceita séries de 3 em 3 h
        // temperaturas e nebulosidade: o dia civil inteiro (também para hoje); chuva e rajada: só o que falta do dia
        const idxT = []; t.forEach((x, i) => { if (x >= D.data + 'T00:00' && x < D.fim) idxT.push(i); });
        const VT = s => idxT.map(i => s[i]).filter(x => x != null), okT = s => VT(s).length >= 8;
        const idxDia = idxT.filter(i => { const hh = +t[i].slice(11, 13); return hh >= 8 && hh <= 19; });
        const pd = pr.filter(ok).map(s => paSoma(V(s))), gd = ga.filter(ok).map(s => Math.max.apply(null, V(s)));
        const tx = te.filter(okT).map(s => Math.max.apply(null, VT(s))), tn = te.filter(okT).map(s => Math.min.apply(null, VT(s)));
        const nd = nu.map(s => paMed((idxDia.length ? idxDia : idxT).map(i => s[i]))).filter(x => x != null);
        if (!pd.length) return null;
        return { mm: paMed(pd), p1: pd.filter(x => x >= 1).length / pd.length, raj: gd.length ? paQ(gd, .9) : null,
          tmax: tx.length ? paMed(tx) : null, tmin: tn.length ? paMed(tn) : null, nuv: nd.length ? paMed(nd) : null };
      });
    } catch (e) { /* modelo indisponível: segue sem ele */ }
  });
  const r1 = (x, d) => x == null ? null : Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0);
  const out = dias.map((D, i) => {
    const v = Object.keys(res).map(m => res[m] && res[m][i]).filter(Boolean);
    if (v.length < PA_CFG.MIN_MODELOS) return { data: D.data, n: v.length };
    const mm = paMed(v.map(x => x.mm)), nuv = paMed(v.map(x => x.nuv));
    // ícone com os códigos WMO que a app já traduz
    const wx = mm >= 10 ? 65 : mm >= 2 ? 63 : mm >= 0.5 ? 61 : nuv == null ? null : nuv < 20 ? 0 : nuv < 45 ? 1 : nuv < 75 ? 2 : 3;
    return { data: D.data, n: v.length, mm: r1(mm, 1), min: r1(Math.min.apply(null, v.map(x => x.mm)), 1), max: r1(Math.max.apply(null, v.map(x => x.mm)), 1),
      prob: Math.round(100 * paMed(v.map(x => x.p1))), raj: r1(paMed(v.map(x => x.raj))), tmax: r1(paMed(v.map(x => x.tmax))), tmin: r1(paMed(v.map(x => x.tmin))),
      nuv: r1(nuv), wx: wx };
  });
  return { gerado: agora, fonte: 'Serviço Municipal de Proteção Civil ' + MUNICIPIO.de + ' ' + MUNICIPIO.nome + ' · consenso de ' + Object.keys(res).length + ' modelos (Open-Meteo)', modelos: Object.keys(res), dias: out };
}

/* ---------- publicação no GitHub ---------- */
function paGitHub_(metodo, corpo) {
  const tok = PropertiesService.getScriptProperties().getProperty(PA_CFG.PROP_TOKEN);
  if (!tok) throw new Error('Falta a propriedade ' + PA_CFG.PROP_TOKEN + ' com a chave do GitHub.');
  const o = { method: metodo, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
  if (corpo) { o.contentType = 'application/json'; o.payload = JSON.stringify(corpo); }
  const r = UrlFetchApp.fetch('https://api.github.com/repos/' + PA_CFG.REPO + '/contents/' + PA_CFG.FICHEIRO + (metodo === 'get' ? '?ref=' + PA_CFG.RAMO : ''), o);
  return { c: r.getResponseCode(), j: (() => { try { return JSON.parse(r.getContentText()); } catch (e) { return {}; } })() };
}

/** Tarefa de hora a hora. */
function publicarPrevisaoApp() {
  const P = paCalcular_();
  const validos = P.dias.filter(d => d.mm != null).length;
  if (validos < 3) { Logger.log('Previsão incompleta (' + validos + ' dias): não publiquei.'); return; }
  const atual = paGitHub_('get');
  let sha = null, antigo = null;
  if (atual.c === 200) { sha = atual.j.sha; try { antigo = JSON.parse(Utilities.newBlob(Utilities.base64Decode(atual.j.content.replace(/\n/g, ''))).getDataAsString('UTF-8')); } catch (e) { antigo = null; } }
  else if (atual.c !== 404) throw new Error('GitHub respondeu ' + atual.c + ' ao ler ' + PA_CFG.FICHEIRO + ': ' + (atual.j.message || ''));
  // só grava se os valores mudaram ou se o ficheiro tem mais de 4 horas (para a app não o dar como antigo)
  const iguais = antigo && JSON.stringify(antigo.dias) === JSON.stringify(P.dias);
  const horas = antigo && antigo.gerado ? (new Date(P.gerado + ':00Z') - new Date(antigo.gerado + ':00Z')) / 36e5 : 99;
  if (iguais && horas < 4) { Logger.log('Sem alterações: não publiquei.'); return; }
  const txt = JSON.stringify(P, null, 1);
  const r = paGitHub_('put', { message: 'Previsão do painel CCOM ' + P.gerado, content: Utilities.base64Encode(Utilities.newBlob(txt, 'application/json').getBytes()), branch: PA_CFG.RAMO, sha: sha || undefined });
  if (r.c !== 200 && r.c !== 201) throw new Error('GitHub respondeu ' + r.c + ' ao gravar: ' + (r.j.message || ''));
  Logger.log('Publicado ' + PA_CFG.FICHEIRO + ' (' + validos + ' dias, ' + P.modelos.length + ' modelos).');
}

function instalarPrevisaoApp() {
  desinstalarPrevisaoApp();
  ScriptApp.newTrigger('publicarPrevisaoApp').timeBased().everyHours(1).create();
  publicarPrevisaoApp();
  Logger.log('Tarefa de hora a hora criada.');
}
function desinstalarPrevisaoApp() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'publicarPrevisaoApp').forEach(t => ScriptApp.deleteTrigger(t));
}
/** Para ver no registo o que seria publicado, sem gravar nada. */
function verPrevisaoApp() { Logger.log(JSON.stringify(paCalcular_(), null, 1)); }
