/**
 * Acesso ao painel CCOM por utilizador e palavra-passe (1 conta por entidade).
 *
 * Ficheiro ADICIONAL no mesmo projeto do Code.gs. Define doPost (login, sessão, alteração de palavra-passe) e as
 * regras de quem vê o quê. A proteção é feita AQUI, no servidor: os dados do Ifprotec só saem com uma sessão válida
 * de um perfil que tenha o módulo "ifprotec". As palavras-passe nunca ficam no painel nem neste ficheiro: ficam
 * nas Propriedades do script, só como "hash" com sal (não é possível ler a palavra-passe original).
 *
 * Contas (utilizador = nome da entidade, sem distinguir maiúsculas): CORMPC (administrador), SMPC, CCOM, CMPC, ULPC,
 * EQUIPAS (equipas do SMPC no terreno, só o ecrã de registo de ocorrências; ver Equipas.gs).
 *
 * Passos: 1) colar este ficheiro no projeto; 2) correr "inicializarAcessos" no editor: cria as palavras-passe que
 * faltarem e escreve-as UMA vez no registo de execução; 3) Implementar > Gerir implementações > editar > Nova versão.
 * Para pôr uma palavra-passe nova: no painel, com a conta CORMPC (botão do perfil), ou no editor com "repor('CCOM')".
 * Para terminar todas as sessões de imediato: correr "terminarTodasAsSessoes".
 */
const AUTH = { SESSAO_H: 168, MAX_FALHAS: 5, BLOQUEIO_MIN: 15, PW_MIN: 10 };

const AUTH_ENTIDADES = { CORMPC: 'CorMPC', SMPC: 'SMPC', CCOM: 'CCOM', CMPC: 'CMPC', ULPC: 'ULPC', EQUIPAS: 'Equipas SMPC', DIRIGENTES: 'Dirigentes SMPC' };

/** Módulos do painel (têm de coincidir com os data-mod do index.html).
 *  ver = só visualiza; editar = também usa as ferramentas do módulo (implica ver).
 *  "equipas": registos das equipas do SMPC no terreno. Quem edita "equipas" e não vê "mapa" entra só no ecrã das equipas. */
const AUTH_TODOS = ['kpis', 'mapa', 'avisos', 'semaforo', 'previsao', 'caudal', 'freguesias', 'prontidao',
                    'anepc_oc', 'ifprotec', 'fontes'];
const AUTH_PERFIS = {
  CORMPC:  { ver: AUTH_TODOS.concat(['equipas']), editar: ['prevencao', 'briefing', 'contratada', 'relatorio', 'mensagens', 'equipas', 'reuniao'], admin: true },
  SMPC:    { ver: AUTH_TODOS.concat(['equipas']), editar: ['prevencao'] },
  CCOM:    { ver: ['kpis', 'mapa', 'avisos', 'semaforo', 'prontidao', 'caudal', 'freguesias', 'previsao', 'fontes', 'anepc_oc', 'ifprotec'], editar: [] },
  CMPC:    { ver: ['kpis', 'mapa', 'avisos', 'semaforo', 'prontidao', 'caudal', 'freguesias', 'previsao', 'fontes', 'ifprotec'], editar: [] },
  ULPC:    { ver: ['kpis', 'mapa', 'avisos', 'semaforo', 'prontidao', 'caudal', 'freguesias', 'anepc_oc'], editar: [] },
  EQUIPAS: { ver: [], editar: ['equipas'] },
  DIRIGENTES: { ver: AUTH_TODOS, editar: ['reuniao'] }
};

function authJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function authProp_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function authSet_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }

function authHex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function authHash_(sal, pw) {
  return authHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + ':' + pw, Utilities.Charset.UTF_8));
}
function authIgual_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function authPw_(id, pw) {
  const sal = Utilities.getUuid();
  authSet_('AUTH_S_' + id, sal);
  authSet_('AUTH_H_' + id, authHash_(sal, pw));
}
function authGerar_() {
  const alf = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  let s = '';
  for (let i = 0; i < 32 && s.length < 16; i += 2) s += alf.charAt(parseInt(hex.substr(i, 2), 16) % alf.length);
  return s;
}
function authSegredo_() {
  let s = authProp_('AUTH_SEGREDO');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); authSet_('AUTH_SEGREDO', s); }
  return s;
}

function authTokenPara_(id) {
  const exp = Date.now() + AUTH.SESSAO_H * 3600e3;
  const payload = Utilities.base64EncodeWebSafe(id + '|' + exp);
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, authSegredo_()));
  return { t: payload + '.' + sig, exp: exp };
}
/** Devolve {id, exp} se o token for válido, senão null. */
function authDeToken_(t) {
  try {
    if (!t) return null;
    const p = String(t).split('.');
    if (p.length !== 2) return null;
    const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(p[0], authSegredo_()));
    if (!authIgual_(sig, p[1])) return null;
    const dec = Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString().split('|');
    const id = dec[0], exp = Number(dec[1]);
    if (!AUTH_PERFIS[id] || !(exp > Date.now())) return null;
    return { id: id, exp: exp };
  } catch (e) { return null; }
}
function authTem_(id, modulo) {
  const p = AUTH_PERFIS[id];
  return !!p && (p.ver.indexOf(modulo) >= 0 || p.editar.indexOf(modulo) >= 0);
}
function authResposta_(id, tk) {
  const p = AUTH_PERFIS[id];
  return { ok: true, t: tk.t, exp: tk.exp, id: id, nome: AUTH_ENTIDADES[id], ver: p.ver, editar: p.editar, admin: !!p.admin };
}

function authLogin_(o) {
  const id = String(o.u || '').trim().toUpperCase();
  const pw = String(o.p || '');
  const cache = CacheService.getScriptCache();
  const chave = 'auth_f_' + (AUTH_PERFIS[id] ? id : 'x');
  const falhas = Number(cache.get(chave) || 0);
  if (falhas >= AUTH.MAX_FALHAS) return { ok: false, erro: 'Demasiadas tentativas. Aguarde ' + AUTH.BLOQUEIO_MIN + ' minutos.' };
  const hash = AUTH_PERFIS[id] ? authProp_('AUTH_H_' + id) : null;
  const sal = AUTH_PERFIS[id] ? authProp_('AUTH_S_' + id) : null;
  if (!hash || !sal || !authIgual_(authHash_(sal, pw), hash)) {
    cache.put(chave, String(falhas + 1), AUTH.BLOQUEIO_MIN * 60);
    Utilities.sleep(1200);
    return { ok: false, erro: 'Utilizador ou palavra-passe incorretos.' };
  }
  cache.remove(chave);
  return authResposta_(id, authTokenPara_(id));
}

/** Chamado pelo doPost. */
function authPost_(o) {
  if (o.acao === 'login') return authJson_(authLogin_(o));
  if (o.acao === 'sessao') {
    const a = authDeToken_(o.t);
    return authJson_(a ? authResposta_(a.id, { t: o.t, exp: a.exp }) : { ok: false, erro: 'sessao' });
  }
  if (o.acao === 'pw') {
    const a = authDeToken_(o.t);
    if (!a) return authJson_({ ok: false, erro: 'sessao' });
    if (!AUTH_PERFIS[a.id].admin) return authJson_({ ok: false, erro: 'Sem permissão.' });
    const alvo = String(o.entidade || '').toUpperCase();
    const nova = String(o.nova || '');
    if (!AUTH_PERFIS[alvo]) return authJson_({ ok: false, erro: 'Entidade desconhecida.' });
    if (nova.length < AUTH.PW_MIN) return authJson_({ ok: false, erro: 'A palavra-passe deve ter pelo menos ' + AUTH.PW_MIN + ' caracteres.' });
    authPw_(alvo, nova);
    return authJson_({ ok: true });
  }
  return null;
}

/** Ponto de entrada dos pedidos POST: acesso primeiro; depois as equipas (Equipas.gs), as camadas reservadas (Camadas.gs), os estados ANEPC (Estados.gs), os contactos (Contactos.gs), o planeamento (Programacao.gs), o briefing semanal (Briefing.gs), as situações em acompanhamento (Situacoes.gs) e o envio de email (Envio.gs). */
function doPost(e) {
  let o;
  try { o = JSON.parse(e.postData.contents); } catch (x) { return authJson_({ ok: false, erro: 'Pedido inválido.' }); }
  const r = authPost_(o);
  if (r) return r;
  if (typeof equipasPost_ === 'function') { const q = equipasPost_(o); if (q) return q; }
  if (typeof camadasPost_ === 'function') { const q = camadasPost_(o); if (q) return q; }
  if (typeof estadosPost_ === 'function') { const q = estadosPost_(o); if (q) return q; }
  if (typeof contactosPost_ === 'function') { const q = contactosPost_(o); if (q) return q; }
  if (typeof programacaoPost_ === 'function') { const q = programacaoPost_(o); if (q) return q; }
  if (typeof briefingPost_ === 'function') { const q = briefingPost_(o); if (q) return q; }
  if (typeof situacoesPost_ === 'function') { const q = situacoesPost_(o); if (q) return q; }
  if (typeof geloPost_ === 'function') { const q = geloPost_(o); if (q) return q; }
  if (typeof envioPost_ === 'function') return envioPost_(e);
  return authJson_({ ok: false, erro: 'Ação desconhecida.' });
}

/** Executar no editor. Cria o que faltar e escreve as palavras-passe geradas no registo de execução. */
function inicializarAcessos() {
  authSegredo_();
  const linhas = [];
  Object.keys(AUTH_PERFIS).forEach(function (id) {
    if (authProp_('AUTH_H_' + id)) { linhas.push(id + ': já tem palavra-passe (não alterada)'); return; }
    const pw = authGerar_();
    authPw_(id, pw);
    linhas.push(id + ': ' + pw);
  });
  Logger.log('Utilizador = nome da entidade. Guarde estas palavras-passe e entregue cada uma só à entidade respetiva:\n' + linhas.join('\n'));
}
/** Gera uma palavra-passe nova para uma entidade, ex.: repor('CCOM'). */
function repor(id) {
  id = String(id || '').toUpperCase();
  if (!AUTH_PERFIS[id]) throw new Error('Entidade desconhecida: ' + id);
  const pw = authGerar_();
  authPw_(id, pw);
  Logger.log(id + ': ' + pw);
}
/** Invalida todas as sessões abertas (todos têm de voltar a entrar). */
function terminarTodasAsSessoes() {
  authSet_('AUTH_SEGREDO', Utilities.getUuid() + Utilities.getUuid());
  Logger.log('Todas as sessões foram terminadas.');
}
