# Painel CCOM · modelo para os municípios

Painel de apoio à decisão para o **Centro de Coordenação Operacional Municipal (CCOM)** e para o **Serviço Municipal de Proteção Civil (SMPC)**. Qualquer município pode adaptá-lo ao seu território e alojá-lo por conta própria.

Junta numa só página:
- a previsão de seis modelos meteorológicos;
- os avisos do IPMA;
- o perigo de incêndio rural, os caudais dos rios, o satélite e os sismos;
- um semáforo com o nível de prontidão recomendado (Monitorização, Vigilância, Alerta, Prontidão);
- o risco por freguesia e os relatórios em PDF;
- as mensagens para a população e as situações em acompanhamento;
- o gelo nas vias, o planeamento e o briefing semanal.

> **Apoio à decisão.** O painel não substitui os avisos oficiais do IPMA nem da ANEPC. Os níveis que propõe são recomendações e têm de ser validados pelo Coordenador Municipal de Proteção Civil. Cada município é responsável pela sua instalação, pela configuração e pelo uso que faz do painel.

## Como está organizado

| Pasta ou ficheiro | O que é | Altera-se? |
|---|---|---|
| `index.html`, `sw.js`, ícones | O painel, comum a todos os municípios | **Não.** As melhorias chegam pelo modelo |
| `config.js` | A configuração do seu município | **Sim**, na sua cópia |
| `municipio/dados.js` | Limites do concelho e das freguesias (CAOP) e dados opcionais | **Sim**, na sua cópia |
| `manifest.webmanifest` | Nome do painel quando instalado no telemóvel ou no computador | **Sim**, na sua cópia |
| `municipios/` | Pacotes prontos para Amares, Barcelos, Esposende, Terras de Bouro e Vila Verde | Copiar para a raiz |
| `servidor/` | O servidor em Google Apps Script: acessos, relatórios, situações, gelo, planeamento | Colar no Apps Script |
| `ferramentas/gerar_municipio.py` | Gera o pacote de qualquer município do país | Opcional |
| `camadas/` | Camadas públicas do Plano Municipal de Emergência (opcional) | Opcional |

Como a configuração fica separada do código, cada município pode atualizar a sua cópia com as melhorias do modelo sem perder o que configurou.

## Começar

Siga o **[GUIA.md](GUIA.md)**. Com o pacote do seu concelho já preparado, a instalação leva cerca de uma hora.

## Propor melhorias

Este modelo é mantido em conjunto pelos municípios que o usam. Para propor uma melhoria ou comunicar um problema, abra uma *issue* em **Issues → New issue** e escolha o formulário. Não é preciso saber programar. Veja o [CONTRIBUTING.md](CONTRIBUTING.md).

## Fontes de dados

IPMA (avisos, perigo de incêndio rural, sismos), Open-Meteo (modelos ECMWF, GFS, ICON, UKMO, GEM e caudais GloFAS), EUMETSAT (satélite), RainViewer (radar), geoapi.pt e CAOP da DGT (limites administrativos), OpenStreetMap (linhas de água). Como fontes opcionais: Ifprotec (ocorrências) e SVARH/APA (barragens).

## Autoria e licença

© 2026 **Coordenador Municipal de Proteção Civil de Braga**.

Licenciado ao abrigo da **Licença Pública da União Europeia (EUPL), versão 1.2**: ver [LICENSE](LICENSE). A EUPL existe em todas as línguas oficiais da UE, incluindo o português, e todas as versões têm o mesmo valor. Pode usar, copiar, adaptar e redistribuir o painel, desde que mantenha este aviso de autoria e a mesma licença nas versões que distribuir.
