# Guia de instalação do painel CCOM

Este guia é para quem não é informático. Para cada passo diz-se onde clicar. Vai precisar de:

- uma **conta Google** do serviço, de preferência institucional (por exemplo `protecaocivil.<concelho>@gmail.com`), para o servidor;
- uma **conta GitHub** do serviço e, nela, uma **organização** gratuita só para o painel (ver o ponto 1). Também pode alojá-lo num servidor da Câmara (ver o ponto 9).

Com o pacote do seu concelho já preparado, conte com cerca de uma hora.

---

## 1. Escolher o endereço e fazer a sua cópia do modelo

**O painel e a app não devem partilhar o mesmo endereço** (`<nome>.github.io`). Se partilharem:
- com a app no endereço principal e o painel numa pasta dentro dele, o telemóvel que já tenha a app pode recusar a instalação do painel, com a mensagem de que a aplicação já está instalada;
- as duas usam o mesmo armazenamento do navegador, e uma falha na app pública pode expor a sessão do painel.

A solução é criar duas **organizações** no GitHub, uma para cada. São gratuitas e ficam ambas na conta do serviço, com o mesmo utilizador e a mesma palavra-passe:

| | Organização (exemplo) | Nome do repositório | Endereço |
|---|---|---|---|
| Painel CCOM | `ccom-amares` | `ccom-amares.github.io` | `https://ccom-amares.github.io/` |
| App Resiliente | `amares-resiliente` | `amares-resiliente.github.io` | `https://amares-resiliente.github.io/` |

Decida os endereços antes de os divulgar. Mudar depois obriga cada pessoa a instalar e a entrar outra vez.

1. **Crie a organização do painel.** Entre no GitHub com a conta do serviço, abra `github.com/account/organizations/new?plan=free`, escreva o nome da organização e o email do serviço e conclua. Não precisa de convidar ninguém. Se o nome já estiver ocupado, escolha outro parecido.
2. Abra `github.com/protecao-civil-cavado/painel-ccom-modelo` e carregue em **Fork** (canto superior direito). Em *Owner* escolha a **organização do painel**, em *Repository name* escreva `<organização>.github.io` e carregue em **Create fork**. Fica com uma cópia ligada ao modelo.
3. Na sua cópia, abra **Settings → Pages**. Em *Branch* escolha `main` e a pasta `/ (root)`, e carregue em **Save**.
4. Passados um ou dois minutos o endereço do painel aparece no topo dessa página, no formato `https://<organização>.github.io/`. Por enquanto mostra só "Falta a configuração do município".

## 2. Pôr a configuração do seu concelho

A pasta `municipios/` tem pacotes prontos para **Amares, Barcelos, Esposende, Terras de Bouro e Vila Verde**. Cada pacote tem:
- `config.js`;
- `manifest.webmanifest`;
- `municipio/dados.js`, com os limites do concelho e das freguesias (CAOP).

Para os copiar para a raiz:
1. Abra `municipios/<concelho>/config.js` e carregue no ícone **Download raw file**. Faça o mesmo com `manifest.webmanifest`.
2. Na raiz da sua cópia, carregue em **Add file → Upload files**, arraste os dois ficheiros e carregue em **Commit changes**.
3. Para o `municipio/dados.js`, use **Add file → Create new file**. Escreva `municipio/dados.js` no nome e cole o conteúdo do ficheiro do pacote.

Se o seu município não estiver na lista, alguém com Python pode gerar o pacote. Deve fazê-lo na sua cópia do repositório, a partir da pasta raiz. A ferramenta escreve a pasta do concelho no diretório onde é executada, por isso copie os três ficheiros dessa pasta para a raiz da cópia:

```
pip install shapely
python3 ferramentas/gerar_municipio.py "Nome do Concelho" [--costa] [--barragem Caniçada] [--app pasta-da-app]
```

## 3. Rever o `config.js`

Abra o `config.js` na sua cópia e carregue no lápis (**Edit**). O que convém rever:

| Campo | O que é |
|---|---|
| `nome`, `de` | Nome do concelho e preposição: "de Amares", "do Porto", "da Maia" |
| `pontos` | Pontos onde se calcula a previsão. O primeiro é o principal; junte, por exemplo, uma zona de serra |
| `costa` | `true` nos concelhos com costa, para entrarem os avisos de agitação marítima |
| `servidor` | Endereço `/exec` do Apps Script (ponto 4) |
| `ccomTel`, `rodape`, `assinatura` | Contactos que aparecem nos relatórios e nos emails |
| `logo` | Caminho do logótipo dos PDF (por exemplo `logo.png`, carregado na raiz) |
| `app` | Nome e repositório da app Resiliente do município, para publicar avisos. Exemplo de repositório: `amares-resiliente/amares-resiliente.github.io` |
| `barragens.ultima` | Barragem de referência a montante (só com o módulo de barragens) |
| `lim` | Limiares de chuva e de vento dos níveis (ver o ponto 7) |
| `unidades`, `origensPlaneamento`, `equipas` | Unidades do seu SMPC, para o briefing, o planeamento e as equipas |
| `modulos` | Liga e desliga módulos (quadro abaixo) |

| Módulo | Para que serve | O que precisa |
|---|---|---|
| `ocorrencias` | Ocorrências em curso no mapa, POSIT e relatórios | Conta do Ifprotec (`IFP_USER`/`IFP_PASS`) |
| `equipas` | Registo das equipas no terreno pelo telemóvel | `instalarEquipas` |
| `barragens` | Barragens do Cávado (SVARH) | Conta do SVARH (`SVARH_USER`/`SVARH_PASS`) |
| `situacoes` | Situações em acompanhamento: ficha, anexos, avisos e parecer | `instalarSituacoes` |
| `gelo` | Pontos críticos de gelo e avisos às Juntas | `instalarGelo` |
| `planeamento`, `briefing` | Planeamento das atividades e briefing semanal | `instalarProgramacao`, `instalarBriefing` |
| `relatorioSemanal` | Relatório semanal ao executivo, com fotografias | `instalarFotosVP` (e ocorrências) |
| `app` | Publicar avisos na app Resiliente | Repositório da app e uma chave do GitHub |

## 4. Instalar o servidor (Google Apps Script)

O servidor trata dos acessos, guarda os dados reservados (situações, gelo, planeamento) e envia os emails. Corre na conta Google do serviço, sem custos.

1. Abra **script.google.com** com a conta do serviço e carregue em **Novo projeto**. Dê-lhe um nome, por exemplo "Painel CCOM".
2. O ficheiro `Código.gs` que aparece tem de ficar em **primeiro lugar**. Apague o conteúdo e cole o de `servidor/Codigo.gs`. No bloco **MUNICÍPIO**, no início, preencha o nome do concelho e os restantes campos.
3. Para cada um dos outros ficheiros da pasta `servidor/`, carregue em **+ → Script**, dê-lhe o mesmo nome sem `.gs` (por exemplo `Auth`) e cole o conteúdo.
   O `OpenMeteo.gs` guarda numa cache partilhada as respostas da Open-Meteo que os painéis obtêm, para os outros painéis as reutilizarem durante 30 minutos. Não o dispense: a Open-Meteo gratuita limita os pedidos por endereço de internet e, numa rede municipal, todos os computadores saem pelo mesmo endereço. Sem ele, com vários painéis abertos, a quota diária esgota-se e o painel fica sem previsão até à meia-noite (UTC). O `Auth.gs` deste modelo já tem a linha que o liga.
4. Grave (ícone da disquete).
5. Na barra de cima, escolha a função **`inicializarAcessos`** e carregue em **Executar**. Autorize o acesso quando o Google pedir. O **registo de execução** mostra uma vez a palavra-passe da conta de arranque **CORMPC**. Copie-a para um local seguro.
6. Execute também os instaladores dos módulos que vai usar: `instalarSituacoes`, `instalarGelo`, `instalarProgramacao`, `instalarBriefing`, `instalarEquipas`, `instalarHistorico`, `instalarFotosVP`. Cada um cria a sua folha ou pasta reservada no Drive.
7. Carregue em **Implementar → Nova implementação**:
   - em *Tipo*, escolha **Aplicação Web**;
   - em *Executar como*, escolha **Eu**;
   - em *Quem tem acesso*, escolha **Qualquer pessoa**.

   A proteção é feita pelas contas do painel, não pelo Google.
8. Copie o endereço que termina em **`/exec`** e cole-o no campo `servidor` do `config.js` (ponto 3).

Sempre que alterar um ficheiro do servidor, crie uma nova versão em **Implementar → Gerir implementações → lápis → Nova versão**. O endereço não muda.

**Propriedades do script**: as chaves e os endereços nunca ficam no código. Defina-as em **Definições do projeto → Propriedades do script**, só para os módulos que usar:

| Propriedade | Para quê |
|---|---|
| `IFP_USER`, `IFP_PASS` | Ifprotec (ocorrências) |
| `SVARH_USER`, `SVARH_PASS` | SVARH da APA (barragens) |
| `SI_EMAILS` | Quem recebe os avisos das situações em acompanhamento |
| `GELO_SMPC_EMAILS`, `GELO_DVP_EMAILS`, `GELO_CC` | Avisos de gelo: SMPC, serviço de vias e Coordenador (em cópia) |
| `GELO_ENVIO` | **Obrigatória para haver envio.** `teste` envia tudo só para `GELO_CC`, com a indicação de a quem seria enviado; `real` envia aos destinatários. Sem esta propriedade, nenhum aviso de gelo é enviado. |
| `GH_TOKEN_APP` | Chave do GitHub para pôr a previsão do painel na app (`instalarPrevisaoApp`) |

## 5. Primeiro acesso e contas

Cada pessoa entra com a sua conta (ex.: `JOANA.SILVA`). As contas não são por entidade: cada uma tem um **perfil**, que define o que vê e edita: CORMPC, SMPC, CCOM, CMPC, ULPC, DIRIGENTES ou EQUIPAS. Os perfis estão definidos em `servidor/Auth.gs`.

1. Abra o endereço do painel e entre com o utilizador **CORMPC** e a palavra-passe do registo. É uma conta de arranque, só para criar a primeira conta pessoal.
2. Carregue no seu nome, no cabeçalho, e depois em **👥 Gerir contas**.
3. Crie a sua conta pessoal, com o perfil CORMPC e **Administrador** assinalado. A palavra-passe aparece uma única vez: copie-a. A partir deste momento, a conta CORMPC deixa de entrar.
4. Entre com a sua conta e crie as restantes: uma por pessoa, com o perfil adequado. Para muitas pessoas de uma vez, use **📥 Importar de Excel**, com as colunas Nome, Utilizador (opcional) e Perfil, e se quiser uma coluna Relatórios (Sim/Não); no fim, o painel descarrega o mesmo Excel com as palavras-passe geradas, que é a única cópia delas. Entregue a cada pessoa a sua palavra-passe. Na primeira entrada, o painel obriga cada um a escolher outra; até lá, não vê nada. Não envie todas as palavras-passe na mesma mensagem: quem entrasse primeiro com a conta de um colega ficava com ela.

Em cada conta pode assinalar **Acesso aos relatórios**. Só as contas com essa caixa assinalada veem o Relatório, o Período, o Relatório ao executivo e o Briefing semanal, seja qual for o perfil.

Desativar uma conta termina de imediato as sessões dessa pessoa. As sessões duram 24 horas; mudar ou repor a palavra-passe termina as sessões abertas noutros dispositivos. Se um dia todas as contas de administrador ficarem inacessíveis, execute `abrirContaCorMPC` no Apps Script: a conta CORMPC volta a entrar, com uma palavra-passe nova escrita no registo. Feche-a depois com `fecharContaCorMPC`.

### Fotografias do Relatório ao executivo

Copie as fotos das ocorrências para a pasta criada por `instalarFotosVP`. Se as puser numa subpasta com o n.º da ocorrência no início do nome (ex.: `20014321 Nome da freguesia`), o painel associa-as a essa ocorrência. As restantes são associadas pelo dia e pela hora, e podem ser mudadas à mão no relatório.

O Relatório ao executivo também inclui o planeamento da semana seguinte, vindo do Planeamento, e o pessoal e os meios e equipamentos, vindos do Briefing semanal. Todas estas partes são editáveis antes de gerar o PDF.

## 6. Confirmar que funciona

- O mapa mostra o concelho e as freguesias.
- O cabeçalho diz "SMPC <concelho>".
- Os indicadores de **Modelos** e de **Avisos IPMA**, no rodapé do cabeçalho, ficam verdes.
- O botão **Relatório** gera um PDF com o nome do concelho.

## 7. Calibrar os níveis

Os limiares de chuva e de vento que vêm no modelo foram calibrados para Braga, com a previsão histórica de 2021 a 2026 comparada com as ocorrências do Ifprotec. Servem de partida, mas cada território reage de forma diferente. Quando tiver histórico de ocorrências do seu concelho, reveja os valores em `lim` no `config.js`, ou peça ajuda através de uma *issue*.

Os dados opcionais de `municipio/dados.js` afinam o risco por freguesia:
- `hist`: histórico de inundações por freguesia;
- `sgif`: incêndios rurais por freguesia;
- `apri`: zonas de risco de inundação da APA.

## 8. Receber as melhorias do modelo

Quando o modelo tiver melhorias, aparece na sua cópia a mensagem *"This branch is X commits behind"*. Carregue em **Sync fork → Update branch**. A sua configuração não é afetada, porque o modelo nunca altera o `config.js`, o `municipio/` nem o `manifest.webmanifest`. Se a melhoria trouxer ficheiros novos para o servidor, as notas da alteração explicam o que colar no Apps Script.

## 9. Alojar num servidor da Câmara

O painel é feito só de ficheiros estáticos (HTML, JavaScript, imagens). Qualquer servidor web os serve, sem base de dados: basta copiar a pasta inteira. Também aqui o painel e a app devem ter endereços diferentes, por exemplo `ccom.cm-<concelho>.pt` e `resiliente.cm-<concelho>.pt`, e não duas pastas do mesmo endereço. O servidor em Apps Script continua a funcionar como está.

## 10. Ajuda e propostas

Use as **Issues** do repositório do modelo, `github.com/protecao-civil-cavado/painel-ccom-modelo/issues`. As propostas ficam visíveis para todos os municípios.

## Segurança da conta Google

O servidor corre com as permissões da conta Google onde está instalado. Use uma conta só para o painel, sem outros dados reservados, com a verificação em dois passos ativa, e dê acesso de edição ao projeto Apps Script só a quem precisa.
