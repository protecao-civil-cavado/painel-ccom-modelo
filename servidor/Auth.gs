/**
 * Acesso ao painel CCOM por contas individuais (uma por pessoa) e perfis de acesso.
 *
 * Ficheiro ADICIONAL no mesmo projeto do Code.gs. Define doPost (login, sessão, palavras-passe, gestão de contas) e as
 * regras de quem vê o quê. A proteção é feita AQUI, no servidor: os dados só saem com uma sessão válida de uma conta
 * cujo perfil tenha o módulo respetivo. As palavras-passe nunca ficam no painel nem neste ficheiro: ficam nas
 * Propriedades do script, só como "hash" com sal (não é possível ler a palavra-passe original).
 *
 * PERFIS (AUTH_PERFIS): CORMPC, SMPC, CCOM, CMPC, ULPC, EQUIPAS, DIRIGENTES. Definem o que se vê e edita.
 * Já não servem para entrar: cada pessoa tem a sua conta (ex.: JOANA.SILVA), com um perfil.
 * ACESSO AOS RELATÓRIOS (Relatório, Período, Relatório VP, Briefing semanal): por conta, caixa "Acesso aos relatórios"
 * em Gerir contas, independente do perfil. Fica em sessao.rel (ver Briefing.gs, Historico.gs, FotosVP.gs).
 * CONTAS: criadas, alteradas, desativadas e apagadas no painel, por quem tenha conta de administrador
 * (botão do utilizador > Gerir contas). Ficam nas Propriedades do script (AUTH_C_<CONTA>).
 *
 * Arranque: enquanto não existir nenhuma conta individual ativa de administrador, a conta CORMPC (antiga) continua a
 * entrar, para o CorMPC criar a sua conta pessoal com administrador. Logo que essa conta exista, a CORMPC fecha.
 * Se todas as contas de administrador ficarem inacessíveis, correr "abrirContaCorMPC" no editor (gera palavra-passe
 * nova para CORMPC e reabre-a até se correr "fecharContaCorMPC").
 *
 * Instalar: 1) colar este ficheiro; 2) correr "inicializarAcessos" (cria o segredo das sessões e copia as contas de
 * AUTH_UTILIZADORES); 3) Implementar > Gerir implementações > editar > Nova versão.
 * Para terminar todas as sessões de imediato: correr "terminarTodasAsSessoes".
 * Sessões de 24 horas. Mudar ou repor a palavra-passe, ou mudar o perfil e as permissões de uma conta, termina as sessões dela.
 * PRIMEIRA ENTRADA: quem recebe uma palavra-passe gerada (conta nova ou reposta) é obrigado a escolher a sua antes de
 * ver seja o que for. Enquanto não a muda, o servidor recusa todos os outros pedidos dessa conta (campo "mudar").
 * Para o exigir também a contas já criadas em que ninguém entrou: correr "obrigarMudancaNaPrimeiraEntrada".
 * Palavras-passe guardadas com PBKDF2-HMAC-SHA256 (2000 iterações) e sal próprio; as contas antigas passam ao novo formato
 * na primeira entrada, sem ser preciso repor nada.
 */
const AUTH = { SESSAO_H: 24, MAX_FALHAS: 5, BLOQUEIO_MIN: 15, PW_MIN: 10, PBKDF2_IT: 2000 };

/** Contas criadas antes da gestão no painel. São copiadas uma vez para as Propriedades do script (com a mesma
 *  palavra-passe) e a partir daí geridas no painel. Pode ficar vazio. */
const AUTH_UTILIZADORES = {
  // 'NOME.APELIDO': { perfil: 'SMPC', nome: 'Nome Apelido (SMPC)', admin: false, relatorios: true }
};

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
/** Formato antigo (SHA-256 com sal): só para verificar contas ainda não convertidas. */
function authHash_(sal, pw) {
  return authHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + ':' + pw, Utilities.Charset.UTF_8));
}
/** PBKDF2-HMAC-SHA256 (RFC 8018), um bloco de 32 bytes. Guardado como "p2$<iterações>$<hex>". */
function authPbkdf2_(sal, pw, it) {
  const chave = Utilities.newBlob(String(pw)).getBytes();
  let u = Utilities.computeHmacSha256Signature(Utilities.newBlob(String(sal)).getBytes().concat([0, 0, 0, 1]), chave);
  const t = u.slice();
  for (let i = 1; i < it; i++) { u = Utilities.computeHmacSha256Signature(u, chave); for (let k = 0; k < t.length; k++) t[k] ^= u[k]; }
  return 'p2$' + it + '$' + authHex_(t);
}
/** Confirma a palavra-passe de uma conta. Uma conta ainda no formato antigo passa ao novo quando a palavra-passe está certa. */
function authVerifica_(id, pw) {
  const hash = authProp_('AUTH_H_' + id), sal = authProp_('AUTH_S_' + id);
  if (!hash || !sal) return false;
  const m = /^p2\$(\d+)\$/.exec(hash);
  if (m) return authIgual_(authPbkdf2_(sal, pw, Number(m[1])), hash);
  if (!authIgual_(authHash_(sal, pw), hash)) return false;
  authSet_('AUTH_H_' + id, authPbkdf2_(sal, pw, AUTH.PBKDF2_IT)); // conversão transparente, sem mudar a sessão
  return true;
}
/** Geração das sessões de uma conta: muda quando a palavra-passe ou o perfil mudam, e as sessões anteriores deixam de valer. */
function authGeracao_(id) { return authProp_('AUTH_G_' + id) || '0'; }
function authNovaGeracao_(id) { authSet_('AUTH_G_' + id, String(Number(authGeracao_(id)) + 1)); }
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
  authSet_('AUTH_H_' + id, authPbkdf2_(sal, pw, AUTH.PBKDF2_IT));
  authNovaGeracao_(id); // termina todas as sessões desta conta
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
  const payload = Utilities.base64EncodeWebSafe(id + '|' + exp + '|' + authGeracao_(id));
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, authSegredo_()));
  return { t: payload + '.' + sig, exp: exp };
}
/** Sessão para usar os dados: null se não for válida ou se a pessoa ainda tiver de escolher a sua palavra-passe.
 *  id = PERFIL (é o que os outros ficheiros verificam); utilizador = conta. */
function authDeToken_(t) { const a = authSessao_(t); return a && !a.mudar ? a : null; }
/** Sessão do token, mesmo com a palavra-passe por mudar. Usar só em "sessao" e "pwpropria". */
function authSessao_(t) {
  try {
    if (!t) return null;
    const p = String(t).split('.');
    if (p.length !== 2) return null;
    const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(p[0], authSegredo_()));
    if (!authIgual_(sig, p[1])) return null;
    const dec = Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString().split('|');
    const conta = dec[0], exp = Number(dec[1]), c = authConta_(conta);
    if (!c || !(exp > Date.now())) return null;
    if ((dec[2] || '0') !== authGeracao_(conta)) return null; // palavra-passe ou perfil mudaram depois de a sessão começar
    return { id: c.perfil, utilizador: conta, nome: c.nome, admin: c.admin, rel: c.rel, mudar: !!c.mudar, exp: exp };
  } catch (e) { return null; }
}
/** Nome de quem fez a alteração, para gravar nos registos (criado_por, alterado_por, autor). */
function authQuem_(a) { return a ? (a.nome || a.utilizador || a.id) : ''; }

/* ---------- Contas individuais (Propriedades do script) ---------- */
function authLerConta_(id) {
  const v = authProp_('AUTH_C_' + id);
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}
function authGravarConta_(id, c) { authSet_('AUTH_C_' + id, JSON.stringify(c)); }
/** Copia uma vez as contas de AUTH_UTILIZADORES para as Propriedades (mantém a palavra-passe já definida). */
function authMigrar_() {
  if (authProp_('AUTH_MIGRADO') === '3') return;
  Object.keys(AUTH_UTILIZADORES).forEach(function (id) {
    const u = AUTH_UTILIZADORES[id], c = authLerConta_(id);
    if (!AUTH_PERFIS[u.perfil]) return;
    if (!c) authGravarConta_(id, { nome: u.nome || id, perfil: u.perfil, admin: u.admin === true, relatorios: u.relatorios === true, ativo: true, criado: new Date().toISOString(), por: 'migração' });
    else if (c.relatorios === undefined && u.relatorios === true) { c.relatorios = true; authGravarConta_(id, c); }
  });
  authSet_('AUTH_MIGRADO', '3');
}
function authTodasContas_() {
  authMigrar_();
  const P = PropertiesService.getScriptProperties().getProperties(), r = [];
  Object.keys(P).forEach(function (k) {
    if (k.indexOf('AUTH_C_') !== 0) return;
    try { const c = JSON.parse(P[k]); c.id = k.slice(7); r.push(c); } catch (e) { }
  });
  return r.sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), 'pt'); });
}
function authHaAdmin_() { return authTodasContas_().some(function (c) { return c.ativo && c.admin && AUTH_PERFIS[c.perfil]; }); }
/** A conta antiga CORMPC só entra no arranque (sem administrador individual) ou se for reaberta no editor. */
function authCorMPCAberta_() { return authProp_('AUTH_CORMPC_ABERTA') === 'sim' || !authHaAdmin_(); }

/** Conta -> {perfil, nome, admin}; null se não existir, estiver desativada ou não puder entrar. */
function authConta_(id) {
  id = String(id || '').toUpperCase();
  if (id === 'CORMPC') return authCorMPCAberta_() ? { perfil: 'CORMPC', nome: 'CorMPC (conta de arranque)', admin: true, rel: true, arranque: true } : null;
  if (AUTH_PERFIS[id]) return null; // as restantes contas de entidade são só perfis
  authMigrar_();
  const c = authLerConta_(id);
  if (!c || !c.ativo || !AUTH_PERFIS[c.perfil]) return null;
  return { perfil: c.perfil, nome: c.nome || id, admin: !!c.admin, rel: !!c.relatorios, mudar: !!c.mudar };
}
function authTem_(id, modulo) {
  const p = AUTH_PERFIS[id];
  return !!p && (p.ver.indexOf(modulo) >= 0 || p.editar.indexOf(modulo) >= 0);
}
function authResposta_(conta, tk) {
  const c = authConta_(conta), p = AUTH_PERFIS[c.perfil];
  if (c.mudar) return { ok: true, t: tk.t, exp: tk.exp, id: c.perfil, utilizador: conta, nome: c.nome, ver: [], editar: [], admin: false, rel: false, arranque: false, mudar: true };
  return { ok: true, t: tk.t, exp: tk.exp, id: c.perfil, utilizador: conta, nome: c.nome, ver: p.ver, editar: p.editar, admin: c.admin, rel: !!c.rel, arranque: !!c.arranque };
}

function authLogin_(o) {
  const id = String(o.u || '').trim().toUpperCase();
  const pw = String(o.p || '');
  const cache = CacheService.getScriptCache();
  const existe = !!authConta_(id);
  const chave = 'auth_f_' + (existe ? id : 'x');
  const falhas = Number(cache.get(chave) || 0);
  if (falhas >= AUTH.MAX_FALHAS) return { ok: false, erro: 'Demasiadas tentativas. Aguarde ' + AUTH.BLOQUEIO_MIN + ' minutos.' };
  if (!existe || !authVerifica_(id, pw)) {
    cache.put(chave, String(falhas + 1), AUTH.BLOQUEIO_MIN * 60);
    Utilities.sleep(1200);
    return { ok: false, erro: 'Utilizador ou palavra-passe incorretos.' };
  }
  cache.remove(chave);
  const c = authLerConta_(id);
  if (c) { c.ultimo = new Date().toISOString(); authGravarConta_(id, c); }
  return authResposta_(id, authTokenPara_(id));
}

/* ---------- Gestão de contas no painel (só administradores) ---------- */
const AUTH_ID_RE = /^[A-Z0-9]+([._-][A-Z0-9]+)*$/;
function authContasPost_(o, a) {
  if (!a.admin) return { ok: false, erro: 'Sem permissão.' };
  const perfis = Object.keys(AUTH_PERFIS).map(function (k) { return { id: k, nome: AUTH_ENTIDADES[k] || k }; });
  if (o.acao === 'contas_lista') {
    return { ok: true, perfis: perfis, eu: a.utilizador, arranque: a.utilizador === 'CORMPC',
      contas: authTodasContas_().map(function (c) { return { id: c.id, nome: c.nome, perfil: c.perfil, admin: !!c.admin, relatorios: !!c.relatorios, ativo: !!c.ativo, criado: c.criado || '', ultimo: c.ultimo || '', tem_pw: !!authProp_('AUTH_H_' + c.id), mudar: !!c.mudar }; }) };
  }
  const id = String(o.id || '').trim().toUpperCase();
  if (!AUTH_ID_RE.test(id) || id.length < 3 || id.length > 40) return { ok: false, erro: 'Utilizador inválido: use letras sem acentos, números e pontos (ex.: JOAO.SILVA).' };
  if (AUTH_PERFIS[id]) return { ok: false, erro: id + ' é o nome de um perfil; escolha outro utilizador.' };
  const proprio = id === a.utilizador, atual = authLerConta_(id);
  if (o.acao === 'contas_gravar') {
    const nome = String(o.nome || '').trim().slice(0, 80), perfil = String(o.perfil || '').toUpperCase();
    if (!nome) return { ok: false, erro: 'Indique o nome.' };
    if (!AUTH_PERFIS[perfil]) return { ok: false, erro: 'Perfil desconhecido.' };
    const admin = o.admin === true, ativo = o.ativo !== false, relatorios = o.relatorios === true;
    if (o.novo && atual) return { ok: false, erro: 'Já existe a conta ' + id + '.' };
    if (!o.novo && !atual) return { ok: false, erro: 'Conta desconhecida.' };
    if (proprio && (!admin || !ativo)) return { ok: false, erro: 'Não pode retirar a administração nem desativar a sua própria conta.' };
    const c = atual || { criado: new Date().toISOString(), por: a.utilizador };
    const mudouAcesso = !!atual && (atual.perfil !== perfil || !!atual.admin !== admin || !!atual.relatorios !== relatorios || !!atual.ativo !== ativo);
    c.nome = nome; c.perfil = perfil; c.admin = admin; c.relatorios = relatorios; c.ativo = ativo; c.alterado = new Date().toISOString(); c.alterado_por = a.utilizador;
    if (o.novo) c.mudar = true; // a palavra-passe gerada só serve para a primeira entrada
    authGravarConta_(id, c);
    const r = { ok: true, id: id };
    if (o.novo) { r.pw = authGerar_(); authPw_(id, r.pw); }
    else if (mudouAcesso && !proprio) authNovaGeracao_(id); // mudou o perfil ou as permissões: a pessoa volta a entrar
    return r;
  }
  if (o.acao === 'contas_repor') {
    if (!atual) return { ok: false, erro: 'Conta desconhecida.' };
    const pw = authGerar_(); authPw_(id, pw);
    atual.mudar = true; authGravarConta_(id, atual);
    return { ok: true, id: id, pw: pw };
  }
  if (o.acao === 'contas_apagar') {
    if (!atual) return { ok: false, erro: 'Conta desconhecida.' };
    if (proprio) return { ok: false, erro: 'Não pode apagar a sua própria conta.' };
    const P = PropertiesService.getScriptProperties();
    ['AUTH_C_', 'AUTH_H_', 'AUTH_S_'].forEach(function (k) { P.deleteProperty(k + id); });
    return { ok: true };
  }
  return null;
}

/** Chamado pelo doPost. */
function authPost_(o) {
  if (o.acao === 'login') return authJson_(authLogin_(o));
  if (o.acao === 'sessao') {
    const a = authSessao_(o.t);
    return authJson_(a ? authResposta_(a.utilizador, { t: o.t, exp: a.exp }) : { ok: false, erro: 'sessao' });
  }
  if (String(o.acao || '').indexOf('contas_') === 0) {
    const a = authDeToken_(o.t);
    if (!a) return authJson_({ ok: false, erro: 'sessao' });
    const r = authContasPost_(o, a);
    return r ? authJson_(r) : null;
  }
  if (o.acao === 'pwpropria') {
    // Cada conta muda a sua própria palavra-passe, confirmando a atual.
    const a = authSessao_(o.t);
    if (!a) return authJson_({ ok: false, erro: 'sessao' });
    const id = a.utilizador, nova = String(o.nova || ''), atual = String(o.atual || '');
    const cache = CacheService.getScriptCache(), chave = 'auth_f_' + id;
    const falhas = Number(cache.get(chave) || 0);
    if (falhas >= AUTH.MAX_FALHAS) return authJson_({ ok: false, erro: 'Demasiadas tentativas. Aguarde ' + AUTH.BLOQUEIO_MIN + ' minutos.' });
    if (!authVerifica_(id, atual)) {
      cache.put(chave, String(falhas + 1), AUTH.BLOQUEIO_MIN * 60);
      Utilities.sleep(1200);
      return authJson_({ ok: false, erro: 'A palavra-passe atual não está certa.' });
    }
    if (nova.length < AUTH.PW_MIN) return authJson_({ ok: false, erro: 'A palavra-passe deve ter pelo menos ' + AUTH.PW_MIN + ' caracteres.' });
    if (nova === atual) return authJson_({ ok: false, erro: 'A nova palavra-passe tem de ser diferente da atual.' });
    cache.remove(chave);
    const conta = authLerConta_(id);
    if (conta) { delete conta.mudar; conta.pw_mudada = new Date().toISOString(); authGravarConta_(id, conta); }
    authPw_(id, nova); // termina as outras sessões desta conta; esta recebe um token novo
    return authJson_(authResposta_(id, authTokenPara_(id)));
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
  if (typeof openMeteoPost_ === 'function') { const q = openMeteoPost_(o); if (q) return q; }
  if (typeof estadosPost_ === 'function') { const q = estadosPost_(o); if (q) return q; }
  if (typeof contactosPost_ === 'function') { const q = contactosPost_(o); if (q) return q; }
  if (typeof programacaoPost_ === 'function') { const q = programacaoPost_(o); if (q) return q; }
  if (typeof briefingPost_ === 'function') { const q = briefingPost_(o); if (q) return q; }
  if (typeof situacoesPost_ === 'function') { const q = situacoesPost_(o); if (q) return q; }
  if (typeof geloPost_ === 'function') { const q = geloPost_(o); if (q) return q; }
  if (typeof envioPost_ === 'function') return envioPost_(e);
  return authJson_({ ok: false, erro: 'Ação desconhecida.' });
}

/** Executar no editor ao instalar: cria o segredo das sessões e copia as contas de AUTH_UTILIZADORES. */
function inicializarAcessos() {
  authSegredo_();
  authMigrar_();
  const linhas = authTodasContas_().map(function (c) { return c.id + ' · ' + c.nome + ' · ' + c.perfil + (c.admin ? ' · administrador' : '') + (c.relatorios ? ' · relatórios' : '') + (c.ativo ? '' : ' · DESATIVADA') + (authProp_('AUTH_H_' + c.id) ? '' : ' · SEM PALAVRA-PASSE'); });
  if (!authProp_('AUTH_H_CORMPC')) { const pw = authGerar_(); authPw_('CORMPC', pw); linhas.push('CORMPC (arranque): ' + pw); }
  Logger.log('Contas:\n' + (linhas.join('\n') || '(nenhuma)') + '\n\nConta de arranque CORMPC ' + (authCorMPCAberta_() ? 'ABERTA: entre com ela e crie a sua conta pessoal de administrador no painel.' : 'fechada (já existe administrador).'));
}
/** Gera uma palavra-passe nova para uma conta, ex.: repor('JOANA.SILVA'). No painel faz-se em Gerir contas. */
function repor(id) {
  id = String(id || '').toUpperCase();
  if (!authLerConta_(id) && id !== 'CORMPC') throw new Error('Conta desconhecida: ' + id);
  const pw = authGerar_(), c = authLerConta_(id);
  authPw_(id, pw);
  if (c) { c.mudar = true; authGravarConta_(id, c); }
  Logger.log(id + ': ' + pw);
}
/** Executar uma vez, se já houver contas criadas antes desta versão: obriga a mudar a palavra-passe nas contas em que
 *  ninguém entrou ainda. As que já estão a ser usadas não mudam. */
function obrigarMudancaNaPrimeiraEntrada() {
  const L = authTodasContas_().filter(function (c) { return !c.ultimo && !c.mudar && authProp_('AUTH_H_' + c.id); });
  L.forEach(function (c) { const id = c.id; delete c.id; c.mudar = true; authGravarConta_(id, c); c.id = id; });
  Logger.log(L.length ? 'Têm de mudar a palavra-passe na primeira entrada:\n' + L.map(function (c) { return c.id; }).join('\n') : 'Não há contas por estrear.');
}
/** Recuperação: reabre a conta CORMPC com palavra-passe nova (escrita no registo). Fechar depois com fecharContaCorMPC. */
function abrirContaCorMPC() {
  const pw = authGerar_(); authPw_('CORMPC', pw); authSet_('AUTH_CORMPC_ABERTA', 'sim');
  Logger.log('Conta CORMPC reaberta. Utilizador: CORMPC · palavra-passe: ' + pw);
}
function fecharContaCorMPC() {
  PropertiesService.getScriptProperties().deleteProperty('AUTH_CORMPC_ABERTA');
  Logger.log(authHaAdmin_() ? 'Conta CORMPC fechada.' : 'Ainda não há conta individual de administrador: a CORMPC continua a entrar até existir uma.');
}
/** Invalida todas as sessões abertas (todos têm de voltar a entrar). */
function terminarTodasAsSessoes() {
  authSet_('AUTH_SEGREDO', Utilities.getUuid() + Utilities.getUuid());
  Logger.log('Todas as sessões foram terminadas.');
}
