/**
 * FotosVP.gs — fotos da semana para o relatório semanal de atividade do SMPC (Vice-Presidente e assessores).
 *
 * As fotos do grupo DPC-OPERACIONAL são copiadas do telemóvel (Android: pasta
 * Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images, ficheiros IMG-AAAAMMDD-WA0000.jpg)
 * para a pasta do Drive criada por instalarFotosVP(). Podem ficar soltas ou em subpastas (uma por semana).
 * Recomendado: manter o nome original da foto e acrescentar o n.º da ocorrência no início
 * (ex.: "20014321 WhatsApp Image 2026-12-18 at 15.47.12.jpeg"), ou uma subpasta por ocorrência com o n.º no nome
 * (ex.: "20014321 Gualtar"). O painel associa essas fotos à ocorrência pelo número; as restantes pelo dia e pela hora.
 * O painel lê a lista, propõe a que ocorrência pertence cada foto e o CorMPC confirma antes de gerar o PDF.
 *
 * Instalação (uma vez):
 *   1. Ficheiros → + → Script → "FotosVP" e colar este ficheiro. Guardar.
 *   2. Executar instalarFotosVP() e aceitar a autorização. O registo mostra o endereço da pasta.
 *   3. Código.gs, em doGet(e), IMEDIATAMENTE ANTES da linha
 *        if (!authTem_(sessao.id, 'ifprotec')) return authJson_({ erro: 'sem_acesso' });
 *      acrescentar:
 *        if (e.parameter.acao === 'fotosvp' || e.parameter.acao === 'fotovp') return fotosVpGet_(e, sessao);
 *   4. Implementar → Gerir implementações → lápis → Nova versão → Implementar.
 *
 * Proteção de dados: as fotos ficam só nesta pasta (conta da Proteção Civil) e só os perfis CORMPC, SMPC e DIRIGENTES (briefing semanal) as veem.
 */
var FVP = {
  PROP: 'FOTOS_VP_PASTA_ID',
  NOME: MUN_SIGLA_NOME + ' · Fotos do relatório semanal (VP) · RESERVADO',
  PERFIS: ['CORMPC', 'SMPC', 'DIRIGENTES'],
  MAX_LOTE: 6,
  FOLGA_DIAS: 21,   // fotos em subpasta com n.º de ocorrência: aceita até 21 dias antes/depois do período
  TZ: 'Europe/Lisbon'
};

function instalarFotosVP() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty(FVP.PROP), f = null;
  if (id) { try { f = DriveApp.getFolderById(id); } catch (e) { f = null; } }
  if (!f) { f = DriveApp.createFolder(FVP.NOME); p.setProperty(FVP.PROP, f.getId()); Logger.log('Pasta criada.'); }
  else Logger.log('A pasta já existia.');
  Logger.log('Pasta das fotos: ' + f.getUrl());
}

function fvpPasta_() {
  var id = PropertiesService.getScriptProperties().getProperty(FVP.PROP);
  if (!id) throw new Error('sem_pasta');
  return DriveApp.getFolderById(id);
}

// data e hora (local) de uma foto, por ordem de confiança:
//  1) no nome do ficheiro: "AAAAMMDD_HHMMSS" (TimePhoto, câmara do telemóvel) ou
//     "AAAA-MM-DD at HH.MM.SS" / "AAAA-MM-DD à(s) HH.MM.SS" (fotos descarregadas do WhatsApp Web/Desktop);
//  2) a data de modificação guardada no Drive, só se for diferente da hora do carregamento (senão é a hora da cópia);
//  3) só o dia (IMG-AAAAMMDD-WA… do WhatsApp no Android) — a foto associa-se pelo dia.
// N.º da ocorrência: no nome da subpasta ("20014321 Gualtar") ou no início do nome da foto
// ("20014321 WhatsApp Image 2026-12-18 at 15.47.12.jpeg" ou "20014321_Gualtar.jpeg"). Esse número não é lido como data.
function fvpDataOk_(a, m, d) { return +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 && +a >= 2020 && +a <= 2099; }
function fvpInfo_(fi, pasta) {
  var nome = fi.getName(), dia = null, hora = null, fonte = null, m, numNome = null, resto = nome;
  // número no início do nome (5 ou mais algarismos), exceto quando o nome começa por data e hora da câmara (AAAAMMDD_HHMMSS)
  if (!/^\s*20\d\d[01]\d[0-3]\d[_\-T ]?\d{6}/.test(nome) && (m = nome.match(/^\s*(\d{5,})(?=\D|$)/))) {
    numNome = m[1]; resto = nome.slice(m[0].length);
  }
  if ((m = resto.match(/(20\d\d)(\d\d)(\d\d)[_\-T ]?(\d\d)(\d\d)(\d\d)/)) && fvpDataOk_(m[1], m[2], m[3]) && +m[4] < 24 && +m[5] < 60) {
    dia = m[1] + '-' + m[2] + '-' + m[3]; hora = m[4] + ':' + m[5]; fonte = 'nome';
  } else if ((m = resto.match(/(20\d\d)-(\d\d)-(\d\d)\D{1,12}?(\d\d)[.:h](\d\d)[.:](\d\d)/)) && fvpDataOk_(m[1], m[2], m[3])) {
    dia = m[1] + '-' + m[2] + '-' + m[3]; hora = m[4] + ':' + m[5]; fonte = 'nome';
  } else if ((m = resto.match(/(?:^|\D)(20\d\d)(\d\d)(\d\d)(?=\D|$)/)) && fvpDataOk_(m[1], m[2], m[3])) {
    dia = m[1] + '-' + m[2] + '-' + m[3];
  }
  var mod = fi.getLastUpdated(), cri = fi.getDateCreated();
  var modTxt = Utilities.formatDate(mod, FVP.TZ, "yyyy-MM-dd'T'HH:mm");
  var preservada = Math.abs(mod.getTime() - cri.getTime()) > 3 * 60e3;   // igual ao carregamento = hora da cópia, não serve
  if (!hora && preservada && (!dia || modTxt.slice(0, 10) === dia)) { dia = modTxt.slice(0, 10); hora = modTxt.slice(11, 16); fonte = 'ficheiro'; }
  var semData = !dia;
  if (!dia) dia = Utilities.formatDate(cri, FVP.TZ, 'yyyy-MM-dd');   // sem data: fica no dia do carregamento, para escolher à mão
  // n.º da ocorrência: na subpasta (números com 5 ou mais algarismos) e no início do nome da foto
  var oc = String(pasta || '').match(/\d{5,}/g) || [];
  if (numNome && oc.indexOf(numNome) < 0) oc.push(numNome);
  return { id: fi.getId(), nome: nome, pasta: pasta, oc: oc, dia: dia, hora: hora, fonte: fonte, semData: semData, bytes: fi.getSize() };
}

function fvpListar_(de, ate) {
  var raiz = fvpPasta_(), out = [];
  var folga = function (d, n) { var t = new Date(d.slice(0, 10) + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  // percorre a pasta e todas as subpastas (ex.: 2026 / DEZEMBRO / SEMANA 1), até 6 níveis
  var junta = function (pasta, nomePasta, nivel) {
    var it = pasta.getFiles();
    while (it.hasNext()) {
      var fi = it.next();
      if (!/^image\//.test(fi.getMimeType())) continue;
      var x = fvpInfo_(fi, nomePasta);
      if (x.dia >= de.slice(0, 10) && x.dia <= ate.slice(0, 10)) out.push(x);
      // numa subpasta com o n.º da ocorrência, entra mesmo com data fora do período (ex.: foto sem hora copiada dias depois);
      // o painel só a usa se o número for de uma ocorrência do período
      else if (x.oc.length && x.dia >= folga(de, -FVP.FOLGA_DIAS) && x.dia <= folga(ate, FVP.FOLGA_DIAS)) { x.fora = true; out.push(x); }
    }
    if (nivel >= 6) return;
    var sp = pasta.getFolders();
    while (sp.hasNext()) { var s = sp.next(); junta(s, (nomePasta ? nomePasta + ' / ' : '') + s.getName(), nivel + 1); }
  };
  junta(raiz, '', 0);
  out.sort(function (a, b) { return (a.dia + (a.hora || '') + a.nome).localeCompare(b.dia + (b.hora || '') + b.nome); });
  return out;
}

// confirma que o ficheiro está dentro da pasta das fotos, em qualquer nível de subpasta
function fvpDentro_(f, raiz) {
  var fila = [], pais = f.getParents();
  while (pais.hasNext()) fila.push({ p: pais.next(), n: 0 });
  while (fila.length) {
    var x = fila.shift();
    if (x.p.getId() === raiz) return true;
    if (x.n >= 6) continue;
    var av = x.p.getParents();
    while (av.hasNext()) fila.push({ p: av.next(), n: x.n + 1 });
  }
  return false;
}

// imagem reduzida (lado maior ~1000 px) em base64, para o painel e o PDF
function fvpImagem_(id, sz) {
  var tam = Math.max(200, Math.min(1600, +sz || 1000));
  try {
    var r = UrlFetchApp.fetch('https://drive.google.com/thumbnail?sz=w' + tam + '&id=' + encodeURIComponent(id), {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (r.getResponseCode() === 200 && /^image\//.test(String(r.getHeaders()['Content-Type'] || r.getHeaders()['content-type'] || '')))
      return { id: id, tipo: 'image/jpeg', b64: Utilities.base64Encode(r.getContent()) };
  } catch (e) {}
  var b = DriveApp.getFileById(id).getBlob();
  return { id: id, tipo: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) };
}

/**
 * GET …/exec?t=<sessão>&acao=fotosvp&de=AAAA-MM-DDTHH:MM&ate=AAAA-MM-DDTHH:MM   → lista das fotos da semana
 * GET …/exec?t=<sessão>&acao=fotovp&ids=id1,id2,…&sz=1000                       → imagens (até 6 por pedido)
 */
function fotosVpGet_(e, sessao) {
  if (!sessao || !sessao.rel) return authJson_({ erro: 'sem_acesso' });   // só contas com "Acesso aos relatórios" (Gerir contas)
  var p = (e && e.parameter) || {};
  try {
    if (p.acao === 'fotovp') {
      var ids = String(p.ids || '').split(',').filter(String).slice(0, FVP.MAX_LOTE);
      var raiz = fvpPasta_().getId();
      return authJson_({ ok: true, imagens: ids.map(function (id) {
        // só ficheiros desta pasta (ou das subpastas)
        return fvpDentro_(DriveApp.getFileById(id), raiz) ? fvpImagem_(id, p.sz) : { id: id, erro: 'fora_da_pasta' };
      }) });
    }
    var re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
    if (!re.test(p.de || '') || !re.test(p.ate || '')) return authJson_({ erro: 'periodo' });
    return authJson_({ ok: true, fotos: fvpListar_(p.de, p.ate) });
  } catch (x) {
    return authJson_({ erro: String(x && x.message || x) === 'sem_pasta' ? 'sem_pasta' : 'drive' });
  }
}

/** Executar no editor depois de copiar algumas fotos para a pasta: mostra nome, dia e hora lidos de cada uma. */
function testarFotosVP() {
  var hoje = new Date(), de = new Date(hoje.getTime() - 14 * 864e5);
  var f = function (d) { return Utilities.formatDate(d, FVP.TZ, "yyyy-MM-dd'T'HH:mm"); };
  var L = fvpListar_(f(de), f(hoje));
  Logger.log(L.length + ' fotos nos últimos 14 dias.');
  L.slice(-60).forEach(function (x) { Logger.log(x.nome + ' · dia ' + x.dia + ' · hora ' + (x.semData ? 'SEM DATA (nome sem data e data do ficheiro perdida na cópia)' : x.hora ? x.hora + ' (do ' + x.fonte + ')' : 'desconhecida') + (x.oc.length ? ' · ocorrência n.º ' + x.oc.join(', ') : '') + (x.pasta ? ' · ' + x.pasta : '')); });
}
