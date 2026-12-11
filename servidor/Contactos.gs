/**
 * Lista de contactos do painel CCOM (Comissão Municipal, CCOM, ULPC, SMPC, ANEPC, entidades e outros grupos).
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". Os contactos estão num ficheiro Excel RESERVADO no Drive da conta da
 * Proteção Civil, chamado "contactos_reservado.xlsx", guardado na pasta "<sigla> <município> · Camadas PMEPC · RESERVADO"
 * (a mesma do pmepc_reservado.json). Nunca vão para o repositório público.
 *
 * O Excel tem de ter os separadores:
 *   - "Contactos": Grupo | Entidade | Função ou cargo | Tipo | Nome | Telefone | Telefone alternativo | Email | Notas | Ordem
 *   - "Acessos":   Grupo | Perfis que veem o grupo (CORMPC, SMPC, CCOM, CMPC, ULPC, EQUIPAS) | Ordem
 * Outros separadores e colunas a mais são ignorados.
 *
 * Para atualizar a lista: substituir o ficheiro no Drive (mesmo nome). O painel mostra as alterações em até 5 minutos
 * (ou logo a seguir, executando limparCacheContactos()). Não precisa de instalação nem de nova implementação.
 */
const CT_CFG = {
  FICHEIRO: 'contactos_reservado.xlsx',
  PROP_PASTA: 'CAM_PASTA_ID',          // pasta reservada criada pelo Camadas.gs
  PERFIS_DEFEITO: 'CORMPC, SMPC, CCOM, CMPC',
  CACHE_S: 300,
  CACHE_K: 'ct_lista_v2'
};
const CT_PERFIS = ['CORMPC', 'SMPC', 'CCOM', 'CMPC', 'ULPC', 'EQUIPAS'];

/** Encontra o Excel: primeiro na pasta reservada, depois em todo o Drive (o mais recente, fora do lixo). */
function ctFicheiro_() {
  const escolhe = it => { let f = null; while (it.hasNext()) { const x = it.next(); if (x.isTrashed()) continue; if (!f || x.getLastUpdated() > f.getLastUpdated()) f = x; } return f; };
  const id = PropertiesService.getScriptProperties().getProperty(CT_CFG.PROP_PASTA);
  let f = null;
  if (id) { try { f = escolhe(DriveApp.getFolderById(id).getFilesByName(CT_CFG.FICHEIRO)); } catch (e) { f = null; } }
  if (!f) f = escolhe(DriveApp.getFilesByName(CT_CFG.FICHEIRO));
  if (!f) throw new Error('Não encontrei o ficheiro ' + CT_CFG.FICHEIRO + ' no Drive.');
  return f;
}

/* ---------- Leitura de um .xlsx sem serviços avançados (o .xlsx é um zip de XML) ---------- */
const ctEnt_ = s => String(s).replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const ctTextos_ = xml => { const out = []; xml.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g, (m, t) => { out.push(t ? ctEnt_(t) : ''); return m; }); return out.join(''); };
const ctCol_ = ref => { const l = String(ref).replace(/\d+/g, ''); let n = 0; for (let i = 0; i < l.length; i++) n = n * 26 + (l.charCodeAt(i) - 64); return n - 1; };

/** Devolve { nomeDoSeparador: [[célula, …], …] } para os separadores pedidos. */
function ctLerXlsx_(blob, pedidos) {
  const z = {};
  Utilities.unzip(blob.setContentType('application/zip')).forEach(b => { z[b.getName().replace(/^\/+/, '')] = b; });
  const txt = n => z[n] ? z[n].getDataAsString('UTF-8') : '';
  const partilhadas = [];
  txt('xl/sharedStrings.xml').replace(/<si>([\s\S]*?)<\/si>/g, (m, si) => { partilhadas.push(ctTextos_(si)); return m; });
  const rels = {};
  txt('xl/_rels/workbook.xml.rels').replace(/<Relationship\b[^>]*>/g, m => {
    const id = (m.match(/\bId="([^"]+)"/) || [])[1], alvo = (m.match(/\bTarget="([^"]+)"/) || [])[1];
    if (id && alvo) rels[id] = alvo.replace(/^\/?xl\//, '').replace(/^\//, '');
    return m;
  });
  const folhas = {};
  txt('xl/workbook.xml').replace(/<sheet\b[^>]*>/g, m => {
    const nome = ctEnt_((m.match(/\bname="([^"]*)"/) || [])[1] || ''), rid = (m.match(/\br:id="([^"]+)"/) || [])[1];
    if (pedidos.indexOf(nome) >= 0 && rels[rid]) folhas[nome] = 'xl/' + rels[rid];
    return m;
  });
  const out = {};
  Object.keys(folhas).forEach(nome => {
    const linhas = [];
    txt(folhas[nome]).replace(/<row\b[^>]*>([\s\S]*?)<\/row>/g, (m, row) => {
      const l = [];
      row.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (mc, at, corpo) => {
        const ref = (at.match(/\br="([A-Z]+\d+)"/) || [])[1], t = (at.match(/\bt="([^"]+)"/) || [])[1] || 'n';
        corpo = corpo || '';
        const v = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 's') val = partilhadas[+v] || '';
        else if (t === 'inlineStr') val = ctTextos_(corpo);
        else if (v != null) val = ctEnt_(v);
        if (ref) l[ctCol_(ref)] = val; else l.push(val);
        return mc;
      });
      linhas.push(Array.from(l, x => x == null ? '' : x));
      return m;
    });
    out[nome] = linhas;
  });
  return out;
}

const ctTxt_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ctTel_ = v => {
  let s = ctTxt_(v, 30);
  if (/^\d+(\.0+)?$/.test(s)) s = s.replace(/\.0+$/, '');            // número guardado como número no Excel
  s = s.replace(/[^\d+ ]/g, '').replace(/\s+/g, ' ').trim();
  return s.replace(/[^\d]/g, '').length >= 3 ? s : '';
};

/** Lê o Excel e devolve { grupos: [{ nome, perfis:[], contactos:[] }], url, lido } (com cache de 5 minutos). */
function ctLer_() {
  const c = CacheService.getScriptCache(), v = c.get(CT_CFG.CACHE_K);
  if (v) return JSON.parse(v);
  const f = ctFicheiro_();
  const X = ctLerXlsx_(f.getBlob(), ['Contactos', 'Acessos']);
  if (!X.Contactos) throw new Error('O ficheiro não tem o separador "Contactos".');
  const acc = {}, ord = {};
  (X.Acessos || []).slice(1).forEach(r => {
    const g = ctTxt_(r[0], 120); if (!g) return;
    acc[g] = String(r[1] || '').toUpperCase().split(/[\s,;]+/).filter(p => CT_PERFIS.indexOf(p) >= 0);
    ord[g] = Number(r[2]) || 99;
  });
  const grupos = {}, ordemG = [];
  X.Contactos.slice(1).forEach((r, i) => {
    const g = ctTxt_(r[0], 120), nome = ctTxt_(r[4], 120), ent = ctTxt_(r[1], 160), tel = ctTel_(r[5]), tel2 = ctTel_(r[6]), email = ctTxt_(r[7], 160);
    if (!g || (!nome && !ent) || (!tel && !tel2 && !email)) return;
    if (!grupos[g]) { grupos[g] = []; ordemG.push(g); }
    grupos[g].push({ ent: ent, fun: ctTxt_(r[2], 160), tipo: ctTxt_(r[3], 40), nome: nome, tel: tel, tel2: tel2, email: email, notas: ctTxt_(r[8], 300), ord: Number(r[9]) || (100000 + i) });
  });
  const lista = ordemG.map((g, i) => ({
    nome: g, perfis: acc[g] || CT_CFG.PERFIS_DEFEITO.split(/[\s,]+/), ord: ord[g] != null ? ord[g] : 1000 + i,
    contactos: grupos[g].sort((a, b) => a.ord - b.ord)
  })).sort((a, b) => a.ord - b.ord);
  const out = { grupos: lista, url: f.getUrl(), lido: new Date().toISOString(), alterado: f.getLastUpdated().toISOString() };
  try { c.put(CT_CFG.CACHE_K, JSON.stringify(out), CT_CFG.CACHE_S); } catch (e) { /* lista grande: sem cache */ }
  return out;
}

/** Ação ct_lista: lista para o perfil da sessão. Chamado pelo doPost do Auth.gs. */
function contactosPost_(o) {
  if (!/^ct_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  if (o.acao !== 'ct_lista') return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  let L;
  try { L = ctLer_(); } catch (e) { return authJson_({ ok: false, erro: String(e.message || e) }); }
  const grupos = L.grupos.filter(g => g.perfis.indexOf(a.id) >= 0)
    .map(g => ({ nome: g.nome, contactos: g.contactos.map(c => { const x = Object.assign({}, c); delete x.ord; return x; }) }));
  const r = { ok: true, grupos: grupos, lido: L.lido, alterado: L.alterado };
  if (AUTH_PERFIS[a.id] && AUTH_PERFIS[a.id].admin) r.url = L.url;
  return authJson_(r);
}

/** Executar depois de substituir o ficheiro, para o painel mostrar já a lista nova. */
function limparCacheContactos() { CacheService.getScriptCache().remove(CT_CFG.CACHE_K); }

/** Executar no editor para confirmar que o ficheiro é lido: escreve no registo os grupos e o número de contactos. */
function verificarContactos() {
  limparCacheContactos();
  const L = ctLer_();
  Logger.log('Ficheiro: ' + L.url);
  L.grupos.forEach(g => Logger.log(g.nome + ': ' + g.contactos.length + ' contactos · perfis ' + g.perfis.join(', ')));
}
