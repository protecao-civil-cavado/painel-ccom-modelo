/**
 * Intermediário da Open-Meteo para o painel CCOM (ação "om").
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". Porquê: a versão gratuita da Open-Meteo limita os pedidos por
 * endereço de internet. Numa rede municipal todos os computadores saem pelo mesmo endereço e, com vários painéis
 * abertos, a quota diária esgota-se. Assim, os painéis pedem ao Apps Script; o Apps Script faz o pedido a partir dos
 * servidores da Google e guarda a resposta em cache durante alguns minutos, para todos os painéis.
 *
 * Instalação: colar este ficheiro; no Codigo.gs, dentro de doGet, logo a seguir à linha
 *     if (e.parameter.acao === 'barragens') return svarhGet_(e, sessao);
 * acrescentar
 *     if (e.parameter.acao === 'om') return openMeteoGet_(e, sessao);
 * e criar uma nova versão da implementação. Se faltar, o painel continua a pedir diretamente à Open-Meteo.
 */
const OM_HOSTS = /^https:\/\/(api|ensemble-api|flood-api|air-quality-api|marine-api)\.open-meteo\.com\/v1\/[a-z]+\?[^\s#]{1,1500}$/;
const OM_TTL = { 'ensemble-api': 1800, 'flood-api': 3600, 'api': 600, 'air-quality-api': 1800, 'marine-api': 1800 };
const OM_PEDACO = 90000;

function openMeteoGet_(e, sessao) {
  const u = String((e.parameter && e.parameter.u) || '');
  if (!OM_HOSTS.test(u)) return authJson_({ erro: 'endereco_invalido' });
  const h = u.match(/^https:\/\/([a-z-]+)\./)[1], ttl = OM_TTL[h] || 600;
  const chave = 'om_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, u)).slice(0, 22);
  const cache = CacheService.getScriptCache();
  const guardado = omLer_(cache, chave);
  if (guardado) return ContentService.createTextOutput(guardado).setMimeType(ContentService.MimeType.JSON);
  let r;
  try { r = UrlFetchApp.fetch(u, { muteHttpExceptions: true }); }
  catch (x) { return authJson_({ erro: 'open_meteo_indisponivel' }); }
  const txt = r.getContentText();
  if (r.getResponseCode() !== 200) {
    let motivo = 'HTTP ' + r.getResponseCode();
    try { motivo = JSON.parse(txt).reason || motivo; } catch (x) {}
    return authJson_({ erro: 'open_meteo', motivo: String(motivo).slice(0, 200) });
  }
  try { omGuardar_(cache, chave, txt, ttl); } catch (x) { console.error('cache: ' + x); }
  return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.JSON);
}

// A cache só aceita 100 KB por valor: comprime e parte em pedaços.
function omGuardar_(cache, chave, txt, ttl) {
  const b = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(txt, 'application/json')).getBytes());
  const n = Math.ceil(b.length / OM_PEDACO), v = {};
  if (n > 40) return; // demasiado grande para a cache: responde sem guardar
  for (let i = 0; i < n; i++) v[chave + '_' + i] = b.slice(i * OM_PEDACO, (i + 1) * OM_PEDACO);
  v[chave] = String(n);
  cache.putAll(v, ttl);
}
function omLer_(cache, chave) {
  const n = +cache.get(chave);
  if (!n) return null;
  const ks = []; for (let i = 0; i < n; i++) ks.push(chave + '_' + i);
  const g = cache.getAll(ks);
  let b = '';
  for (let i = 0; i < n; i++) { if (g[ks[i]] == null) return null; b += g[ks[i]]; }
  try {
    return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b), 'application/x-gzip')).getDataAsString();
  } catch (x) { return null; }
}

/** Executar à mão no editor para confirmar que o Apps Script chega à Open-Meteo. */
function testarOpenMeteo() {
  const u = 'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=41.55&longitude=-8.42&hourly=precipitation&forecast_days=1&models=ecmwf_ifs025';
  const r = UrlFetchApp.fetch(u, { muteHttpExceptions: true });
  Logger.log('Open-Meteo a partir do Apps Script: HTTP ' + r.getResponseCode() + ' · ' + r.getContentText().slice(0, 120));
}
