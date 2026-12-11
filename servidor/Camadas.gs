/**
 * Camadas RESERVADAS do PMEPC do município no mapa do painel CCOM.
 *
 * Ficheiro ADICIONAL no projeto "Dashboard SMPC". Os dados ficam num único ficheiro (pmepc_reservado.json) numa pasta
 * do Google Drive da conta da Proteção Civil. Nada vai para o GitHub: o painel pede cada camada aqui, com a sessão
 * de quem está a ver, e só recebe as camadas que o seu perfil pode ver (CAM_LISTA, campo "perfis").
 *
 * Instalação (uma vez):
 *   1) colar este ficheiro num script novo chamado "Camadas";
 *   2) executar "instalarCamadas": cria a pasta "<sigla> <município> · Camadas PMEPC · RESERVADO" e escreve o endereço no registo;
 *   3) abrir essa pasta no Google Drive e carregar lá o ficheiro pmepc_reservado.json;
 *   4) executar "verificarCamadas" (confirma que o ficheiro é lido e conta os elementos de cada camada);
 *   5) Implementar > Gerir implementações > lápis > Nova versão. O endereço /exec não muda.
 * Para atualizar os dados: substituir o ficheiro na pasta (mesmo nome). Não é preciso nova versão.
 */
const CAM_CFG = { PASTA: MUN_SIGLA_NOME + ' · Camadas PMEPC · RESERVADO', PROP: 'CAM_PASTA_ID', FICHEIRO: 'pmepc_reservado.json' };

const CAM_TODOS = ['CORMPC', 'SMPC'];
const CAM_CCOM = ['CORMPC', 'SMPC', 'CCOM'];
/** Catálogo: id (chave no ficheiro), nome, letra e cor do ícone, e perfis que a podem ver. */
const CAM_LISTA = [
  { id: 'pontos_agua',   nome: 'Pontos de água (RPA 2026)',        letra: 'Á',  cor: '#2563eb', fonte: MUN_SIGLA_NOME, perfis: CAM_CCOM.concat(['ULPC']),
    corPor: { campo: 'Grupo', cores: { 'Armazenamento de água': '#2563eb', 'Planos de água': '#0d9488', 'Tomadas de água': '#0ea5e9' } } },
  { id: 'hidrantes',     nome: 'Hidrantes (marcos e bocas de incêndio)', letra: 'h', cor: '#38bdf8', fonte: MUN_SIGLA_NOME, perfis: CAM_CCOM.concat(['ULPC']), estilo: 'circulo' },
  { id: 'rvf',           nome: 'Rede viária florestal (RVF 2026)',     letra: '═',  cor: '#a16207', fonte: MUN_SIGLA_NOME, perfis: CAM_CCOM.concat(['ULPC']),
    corPor: { campo: 'Rede DFCI', cores: { '1.ª ordem': '#dc2626', '2.ª ordem': '#f97316', '3.ª ordem': '#eab308' } }, tracejado: { campo: 'Operacionalidade', valor: 'Inoperacional' } },
  { id: 'hist_incendios', nome: 'Incêndios rurais 2021-26 (quadrículas de 1 km)', letra: '🔥', cor: '#f97316', fonte: 'Ifprotec', perfis: CAM_CCOM,
    corPor: { campo: 'Classe', cores: { '1': '#fde68a', '2 a 3': '#fb923c', '4 a 6': '#ef4444', '7 ou mais': '#7f1d1d' } } },
  { id: 'zcr_zrr',       nome: 'ZCR/ZRR · Locais temporários',     letra: 'Z',  cor: '#65a30d', fonte: MUN_SIGLA_NOME, perfis: CAM_CCOM },
  { id: 'heliporto',     nome: 'Heliporto',                        letra: 'Hp', cor: '#0f766e', perfis: CAM_CCOM },
  { id: 'postos_comb',   nome: 'Postos de combustível',            letra: 'Cb', cor: '#f97316', perfis: CAM_CCOM },
  { id: 'equip_saude',   nome: 'Equipamentos de saúde',            letra: '+',  cor: '#16a34a', perfis: CAM_CCOM },
  { id: 'escolares',     nome: 'Estabelecimentos de ensino',       letra: 'E',  cor: '#60a5fa', perfis: CAM_CCOM },
  { id: 'pav_cobertos',  nome: 'Pavilhões desportivos cobertos',   letra: 'D',  cor: '#8b5cf6', perfis: CAM_CCOM },
  { id: 'etar',          nome: 'ETAR',                             letra: '~',  cor: '#0891b2', perfis: CAM_CCOM },
  { id: 'estacoes',      nome: 'Estações ferroviárias',            letra: 'F',  cor: '#94a3b8', perfis: CAM_CCOM },
  { id: 'transmissores', nome: 'Emissores de telecomunicações',    letra: 'Tx', cor: '#e879f9', perfis: CAM_CCOM },
  { id: 'patrimonio',    nome: 'Património',                       letra: 'Pt', cor: '#d97706', perfis: CAM_CCOM },
  { id: 'areas_ind',     nome: 'Áreas industriais',                letra: 'I',  cor: '#ca8a04', perfis: CAM_CCOM },
  { id: 'ruinas',        nome: 'Edifícios em ruína',               letra: '!',  cor: '#b91c1c', perfis: CAM_CCOM },
  { id: 'rede_eletrica', nome: 'Rede elétrica AT/MT',              letra: '⚡', cor: '#facc15', perfis: CAM_TODOS }
];

function instalarCamadas() {
  const p = PropertiesService.getScriptProperties();
  let pasta = null, id = p.getProperty(CAM_CFG.PROP);
  if (id) { try { pasta = DriveApp.getFolderById(id); } catch (e) { pasta = null; } }
  if (!pasta) { pasta = DriveApp.createFolder(CAM_CFG.PASTA); p.setProperty(CAM_CFG.PROP, pasta.getId()); }
  Logger.log('Pasta: ' + pasta.getUrl() + '\nCarregue lá o ficheiro ' + CAM_CFG.FICHEIRO + ' e execute verificarCamadas.');
}
function camDados_() {
  const id = PropertiesService.getScriptProperties().getProperty(CAM_CFG.PROP);
  if (!id) throw new Error('Pasta das camadas por instalar (executar instalarCamadas).');
  const it = DriveApp.getFolderById(id).getFilesByName(CAM_CFG.FICHEIRO);
  if (!it.hasNext()) throw new Error('Falta o ficheiro ' + CAM_CFG.FICHEIRO + ' na pasta das camadas.');
  return JSON.parse(it.next().getBlob().getDataAsString('UTF-8'));
}
function verificarCamadas() {
  const d = camDados_();
  Logger.log(CAM_LISTA.map(function (c) { return c.id + ': ' + (d[c.id] ? d[c.id].features.length + ' elementos' : 'EM FALTA'); }).join('\n'));
}
function camPode_(id, c) { return c.perfis.indexOf(id) >= 0; }

/** Chamado a partir do doPost (Auth.gs). Ações: cam_lista; cam_get {id}. Devolve null se a ação não for das camadas. */
function camadasPost_(o) {
  if (!/^cam_/.test(String(o.acao || ''))) return null;
  const a = authDeToken_(o.t);
  if (!a) return authJson_({ ok: false, erro: 'sessao' });
  try {
    const lista = CAM_LISTA.filter(function (c) { return camPode_(a.id, c); });
    if (o.acao === 'cam_lista')
      return authJson_({ ok: true, camadas: lista.map(function (c) { return { id: c.id, nome: c.nome, letra: c.letra, cor: c.cor, estilo: c.estilo || null, fonte: c.fonte || null, corPor: c.corPor || null, tracejado: c.tracejado || null }; }) });
    if (o.acao === 'cam_get') {
      const c = lista.filter(function (x) { return x.id === String(o.id || ''); })[0];
      if (!c) return authJson_({ ok: false, erro: 'sem_acesso' });
      const g = camDados_()[c.id];
      if (!g) return authJson_({ ok: false, erro: 'Camada em falta no ficheiro.' });
      return authJson_({ ok: true, id: c.id, geojson: g });
    }
    return authJson_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    return authJson_({ ok: false, erro: 'Erro no servidor: ' + e.message });
  }
}
