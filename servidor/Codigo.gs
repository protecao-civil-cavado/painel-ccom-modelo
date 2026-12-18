/* ======================= MUNICÍPIO (configuração do servidor) =======================
   Este bloco tem de ficar no INÍCIO do Codigo.gs, e o Codigo.gs tem de ser o primeiro ficheiro do projeto:
   os outros ficheiros usam estes valores. Altere só o que está entre as chavetas. */
var MUNICIPIO = {
  nome: 'Município',            // ex.: 'Amares'
  de: 'de',                     // 'de', 'do' ou 'da' (ex.: 'Proteção Civil de Amares')
  sigla: 'SMPC',
  ipmaArea: 'BRG',              // área dos avisos do IPMA (distrito): BRG = Braga, VCT = Viana do Castelo, PTO = Porto...
  centro: [41.55, -8.42],       // ponto principal da previsão (o mesmo do config.js do painel)
  appRepo: '',                  // repositório GitHub da app Resiliente (ex.: 'conta/conta.github.io'); vazio = sem app
  appNome: '',                  // ex.: 'Amares Resiliente'
  ifprotecEntidade: 'SMPC',     // nome da entidade do município no Ifprotec (só se usar o Ifprotec)
  unidades: ['CorMPC', 'SMPC'], // participantes do briefing semanal
  origens: ['Executivo', 'CORMPC', 'SMPC', 'Junta de Freguesia', 'Munícipe'] // origens possíveis das atividades do planeamento
};
var MUN_SIGLA_NOME = MUNICIPIO.sigla + ' ' + MUNICIPIO.nome;
var MUN_PC = 'Proteção Civil ' + MUNICIPIO.de + ' ' + MUNICIPIO.nome;
/* ==================================================================================== */

/**
 * Intermediário Ifprotec -> Painel SMPC (SÓ LEITURA)
 *
 * - Guarda o utilizador/palavra-passe nas "Propriedades do script" (nunca no código).
 * - Pede o token ao Ifprotec (POST /token) e reutiliza-o (válido 30 min).
 * - Chama APENAS GET /Alerts (ocorrências do dia). Nada mais é exposto.
 * - Devolve só campos essenciais: sem moradas, contactos, nomes, descrições livres,
 *   nem dados de vítimas. Coordenadas arredondadas a ~100 m.
 */
const BASE = 'https://ifprotec.com/api';
const CACHE_SEGUNDOS = 25;

// Mesmo que passem o filtro acima, estas naturezas nunca saem (rotina, exercícios, vistorias).
const EXCLUIR = /exerc[ií]cio|DFCI|simulacro/i;
// Janela de tempo (hora de Lisboa): as ocorrências do SMPC só entram se registadas nas últimas ULTIMAS_HORAS;
// as dos Bombeiros não têm limite de dias (ver naJanela_).
// O Ifprotec devolve também ocorrências abertas de dias anteriores (p. ex. vistorias em "Despacho"):
// essas ficam de fora por este filtro.
const ULTIMAS_HORAS = 24;
// Pede também as últimas encerradas (parâmetro filters.loadLastClosedAlerts), para cobrir as 24 h
// quando passam da meia-noite. Se der problema, pôr false.
const CARREGAR_ULTIMAS_ENCERRADAS = true;

// Estados fechados do Ifprotec: encerrada, análise, RO pendente, anulada, cancelada, concluída.
// Qualquer outro estado (alerta, despacho, chegada ao local, em resolução, etc.) conta como ativo,
// para que um estado intermédio novo não faça desaparecer uma ocorrência com meios no terreno.
const ESTADOS_FECHADOS = /encerrad|an[aá]lise|ro\s*pendente|anulad|cancelad|conclu[ií]d|fechad/i;
function ativa_(o) { const e = String(o.estado || '').trim(); return !!e && !ESTADOS_FECHADOS.test(e); }

// Regras (a natureza tem de ser relevante; ver RELEVANTES):
//  - Bombeiros (BS / BV): só em estado ativo (qualquer estado que não seja fechado), de QUALQUER dia:
//    uma ocorrência de bombeiros que continue "em curso" há mais de 24 h continua a aparecer;
//  - restantes (SMPC do município): estado ativo E registada nas últimas ULTIMAS_HORAS.
function bombeiros_(o) { return /^\s*(BS|BV)\b|sapador|volunt/i.test(o.entidadeNome || ''); }
function visivel_(o) { return ativa_(o); }
function naJanela_(o, lim) { return bombeiros_(o) || recente_(o, lim); }
function limite_() {
  return Utilities.formatDate(new Date(Date.now() - ULTIMAS_HORAS * 3600 * 1000), 'Europe/Lisbon', "yyyy-MM-dd'T'HH:mm:ss");
}
function recente_(o, lim) { return !!o.data && String(o.data).slice(0, 19) >= lim; }
// SMPC do município: aparecem TODAS as ocorrências, qualquer natureza (reuniões, simulacros, exercícios, etc.).
// Bombeiros (BS / BV): aparecem TODAS as ocorrências, exceto as de doença súbita e trauma (EXCLUIR_SAUDE).
// Para as restantes entidades mantém-se o filtro por natureza (RELEVANTES).
const EXCLUIR_SAUDE = /doen[çc]a\s+s[uú]bita|trauma/i;
function smpc_(o) { return String(o.entidadeNome || '').trim().toLowerCase() === String(MUNICIPIO.ifprotecEntidade).toLowerCase(); }
function relevante_(o) {
  if (smpc_(o)) return true;
  const n = o.natureza || '';
  if (bombeiros_(o)) return !EXCLUIR_SAUDE.test(n);
  return RELEVANTES.test(n) && !EXCLUIR.test(n);
}

// Naturezas que podem sair com detalhe no painel público. Tudo o resto (ex.: doença súbita,
// transporte de doentes, acidentes com pessoas) só entra na contagem "outras", sem local.
// Ajustar esta lista conforme as naturezas que a plataforma usa.
const RELEVANTES = /inunda|cheia|alagament|água|agua|árvore|arvore|derrocad|deslizament|desabament|vento|tempest|tromba|granizo|neve|gelo|telhado|cobertura|poste|cabo|incêndio|incendio|fogo|queimada|fuga|gás|gas|limpeza|sinaliza|obstru|via pública|acidente|rodovi|ferrovi|atropelament|colis[aã]o|despiste|capotament|abalroament|descarrilament|vistoria|inspe[cç][aã]o|queda (de )?(elementos|estruturas)|elementos em perigo|perigo de queda|movimentos? de massa|colapso|estrutura edificada|abatimento|demoli[cç]/i;

function token_(forcar) {
  const cache = CacheService.getScriptCache();
  if (!forcar) {
    const guardado = cache.get('ifp_token');
    if (guardado) return guardado;
  }
  const p = PropertiesService.getScriptProperties();
  const r = UrlFetchApp.fetch(BASE + '/token', {
    method: 'post',
    payload: {
      grant_type: 'password',
      username: p.getProperty('IFP_USER'),
      password: p.getProperty('IFP_PASS')
    },
    muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) throw new Error('token HTTP ' + r.getResponseCode());
  const j = JSON.parse(r.getContentText());
  const duracao = Math.max(60, Math.min((j.expires_in || 1800) - 120, 1500));
  cache.put('ifp_token', j.access_token, duracao);
  return j.access_token;
}

function pedirAlertas_(t) {
  return UrlFetchApp.fetch(BASE + '/Alerts' + (CARREGAR_ULTIMAS_ENCERRADAS ? '?filters.loadLastClosedAlerts=true' : ''), {
    method: 'get',
    headers: { Authorization: 'Bearer ' + t, Accept: 'application/json' },
    muteHttpExceptions: true
  });
}

function alertas_() {
  let r = pedirAlertas_(token_(false));
  if (r.getResponseCode() === 401) r = pedirAlertas_(token_(true));
  if (r.getResponseCode() !== 200) throw new Error('Alerts HTTP ' + r.getResponseCode());
  const lista = JSON.parse(r.getContentText());
  if (!Array.isArray(lista)) throw new Error('Alerts: formato inesperado (' + String(r.getContentText()).slice(0, 80).replace(/[\r\n]+/g, ' ') + ')');
  return lista;
}

// Nome com que cada entidade aparece no painel (chave = nome que vem do Ifprotec).
const NOMES_ENTIDADES = {
  // 'Nome no Ifprotec': 'Nome no painel'
};
function nomeEntidade_(o) {
  if (!o) return null;
  const original = o.Description || o.Initials || null;
  return (original && NOMES_ENTIDADES[original]) || original;
}

function simplificar_(a) {
  const arred = function (v, f) {
    return (typeof v === 'number' && isFinite(v) && v !== 0) ? Math.round(v * f) / f : null;
  };
  const nat = a.Code ? a.Code.Description : null;
  const ehVistoria = /vistoria|inspe[cç][aã]o/i.test(nat || '');
  // O texto livre nunca sai: só se usa para reconhecer que a vistoria é de SCIE.
  const textoLivre = [a.Description, a.AlertDescription, a.WorkDescription, a.Obs].join(' ');
  const natFinal = (ehVistoria && /\bSCIE\b|seguran[cç]a contra inc[eê]ndio|categoria de risco/i.test(textoLivre)) ? 'Vistoria SCIE' : nat;
  // Vistorias: localização só aproximada (~1 km), para não apontar o estabelecimento.
  const f = ehVistoria ? 100 : 1000;
  return {
    id: a.Number || null,
    data: a.Date || null,
    fim: a.DateReturn || null,
    estado: a.Status ? a.Status.Description : null,
    cor: a.Status ? a.Status.Color : null,
    natureza: natFinal,
    codigo: a.Code ? a.Code.Number : null,
    entidade: nomeEntidade_(a.Organization),
    entidadeNome: nomeEntidade_(a.Organization),
    freguesia: a.Parish ? a.Parish.Description : null,
    concelho: (a.City && a.City.Description) ||
              (a.Parish && a.Parish.City && a.Parish.City.Description) || null,
    lat: arred(a.Latitude, f),
    lon: arred(a.Longitude, f),
    operacionais: (a.Humans != null) ? a.Humans : null,
    veiculos: (a.Materials != null) ? a.Materials : null
  };
}

/** Endereço do painel (Aplicação Web). Só responde com uma sessão válida (token "t") de um perfil com o módulo "ifprotec". */
function doGet(e) {
  const sessao = authDeToken_(e && e.parameter && e.parameter.t);
  if (!sessao) return authJson_({ erro: 'sessao' });
  if (e.parameter.acao === 'barragens') return svarhGet_(e, sessao);
  if (e.parameter.acao === 'om') return openMeteoGet_(e, sessao); // OpenMeteo.gs
  if (e.parameter.acao === 'fotosvp' || e.parameter.acao === 'fotovp') return fotosVpGet_(e, sessao);
  if (!authTem_(sessao.id, 'ifprotec')) return authJson_({ erro: 'sem_acesso' });
  if (e.parameter.acao === 'hist') return historicoGet_(e, sessao);
  const cache = CacheService.getScriptCache();
  let saida = cache.get('ifp_saida');
  if (!saida) {
    let corpo;
    try {
      const lim = limite_();
      const brutas = alertas_().map(simplificar_);
      const todas = brutas.filter(function (o) { return naJanela_(o, lim); });
      // Só sai o detalhe das ocorrências ligadas a meteorologia/proteção civil.
      // As restantes (saúde, transporte de doentes, etc.) contam apenas no total.
      const relevantes = todas.filter(relevante_);
      const visiveis = relevantes.filter(visivel_);
      const outrasPorFreguesia = {};
      todas.filter(function (o) { return !relevante_(o); }).forEach(function (o) {
        const f = o.freguesia || '(sem freguesia)';
        outrasPorFreguesia[f] = (outrasPorFreguesia[f] || 0) + 1;
      });
      corpo = {
        atualizado: new Date().toISOString(),
        horas: ULTIMAS_HORAS,
        api: brutas.length, // registos devolvidos pelo Ifprotec antes dos filtros (diagnóstico)
        total: todas.length,
        outras: todas.length - relevantes.length, // naturezas que não saem com detalhe
        outrasPorFreguesia: outrasPorFreguesia,
        encerradas: relevantes.length - visiveis.length, // SMPC fora dos estados ativos
        emCurso: todas.filter(ativa_).length, // todas as naturezas, estados não fechados (só o número)
        ocorrencias: visiveis,
        // Encerradas (ou noutro estado) das naturezas relevantes: só os campos necessários, para o POSIT do painel
        hist: relevantes.filter(function (o) { return !visivel_(o); }).map(function (o) {
          return { id: o.id, data: o.data, natureza: o.natureza, entidadeNome: o.entidadeNome, estado: o.estado, freguesia: o.freguesia, lat: o.lat, lon: o.lon };
        })
      };
    } catch (e) {
      console.error(String(e && e.message || e));
      corpo = { erro: 'indisponivel' };
    }
    saida = JSON.stringify(corpo);
    if (!corpo.erro && saida.length < 90000) cache.put('ifp_saida', saida, CACHE_SEGUNDOS);
  }
  return ContentService.createTextOutput(saida).setMimeType(ContentService.MimeType.JSON);
}

/** Executar uma vez, à mão, no editor: confirma o login e mostra a 1.ª ocorrência já simplificada. */
function testar() {
  const lim = limite_();
  const bruto = alertas_().map(simplificar_);
  const datas = bruto.map(function (o) { return o.data; }).filter(Boolean).sort();
  const cru = alertas_()[0];
  if (cru) Logger.log('Campos da 1.ª ocorrência (só nomes): ' + Object.keys(cru).join(', ') + ' | Organization: ' + JSON.stringify(cru.Organization && { Description: cru.Organization.Description, Initials: cru.Organization.Initials }) + ' | Date: ' + cru.Date);
  Logger.log('Devolvidas pela API: ' + bruto.length + ' | datas de ' + (datas[0] || '?') + ' a ' + (datas[datas.length - 1] || '?'));
  const todas = bruto.filter(function (o) { return naJanela_(o, lim); });
  Logger.log('Na janela (SMPC: últimas ' + ULTIMAS_HORAS + ' h desde ' + lim + '; Bombeiros: qualquer dia): ' + todas.length + ' | ignoradas por serem do SMPC e antigas: ' + (bruto.length - todas.length));
  const estados = {};
  todas.forEach(function (o) { const e = o.estado || '(sem estado)'; estados[e] = (estados[e] || 0) + 1; });
  Logger.log('Estados (na janela):\n' + JSON.stringify(estados, null, 2));
  Logger.log('Em curso (estados não fechados; todas as naturezas, na janela): ' + todas.filter(ativa_).length);
  Logger.log('Decisão por ocorrência (data | estado | entidade | natureza | resultado):\n' +
    todas.map(function (o) {
      const r = !relevante_(o) ? 'só conta (natureza não pública)' : (visivel_(o) ? 'SAI no painel' : 'oculta (estado não ativo)');
      return String(o.data).slice(5, 16) + ' | ' + o.estado + ' | ' + o.entidadeNome + ' | ' + o.natureza + ' | ' + r;
    }).join('\n'));
}