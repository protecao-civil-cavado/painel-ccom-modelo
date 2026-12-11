# Como contribuir

Os modelos do painel CCOM e da app Resiliente são partilhados entre os municípios que os usam. Uma melhoria feita para um concelho fica disponível para todos.

## Propor uma melhoria ou comunicar um problema (sem programar)

1. Abra **Issues → New issue** no repositório do modelo.
2. Escolha **Proposta de melhoria** ou **Problema**.
3. Preencha o formulário: o que se pretende, em que município, com que prioridade e, se ajudar, uma imagem.

As propostas são discutidas em conjunto e ficam visíveis para todos. Quando uma proposta é aceite e feita, a *issue* fecha com a indicação da alteração. Cada município recebe-a na sua cópia com **Sync fork**.

## Contribuir com código

1. Faça a alteração na sua cópia, num ramo próprio.
2. Abra um **Pull request** para o modelo, a explicar o que muda e porquê.
3. Regras:
   - **Nada de dados próprios de um município no código comum.** O que é local vai para `config.js` ou `municipio/dados.js`. Se precisar de um parâmetro novo, acrescente-o ao `config.js` com um valor por defeito no `index.html`.
   - **Nada de dados reservados nem de credenciais** (palavras-passe, chaves, contactos pessoais, dados de vítimas) nos repositórios. Ficam nas Propriedades do Apps Script ou nas folhas e pastas reservadas do Drive.
   - Mantenha o português de Portugal nos textos.
   - Teste com pelo menos dois pacotes de `municipios/`.
   - Se mexer no `index.html` ou no `sw.js`, suba a versão da cache no `sw.js`.

## Autoria

Ao contribuir, aceita que a sua contribuição fica sob a mesma licença (EUPL 1.2). A autoria do modelo original é do Coordenador Municipal de Proteção Civil de Braga. As contribuições ficam registadas no histórico do repositório.
