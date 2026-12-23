# Do Contrato à Chave

App desktop (Electron) para acompanhar investimentos em imóveis na planta no Brasil.

## Como baixar e abrir (sem instalar)
Na página [Releases](https://github.com/SamadhyManfro/do-contrato-a-chave/releases) há duas versões. Nenhuma instala nada no computador.

| Versão | Arquivo | Abertura |
|---|---|---|
| **Pasta portátil (recomendada)** | `DoContratoAChave-<versão>-pasta-portatil.zip` | menos de 1 segundo |
| Arquivo único | `DoContratoAChave-<versão>-portatil.exe` | cerca de 10 segundos na primeira vez de cada versão; depois, menos de 1 segundo |

**Pasta portátil:** descompacte o .zip numa pasta (pode ser dentro do Google Drive) e abra `Do Contrato à Chave.exe`. Os dados ficam em `Do Contrato a Chave - dados`, dentro da mesma pasta. Para atualizar, descompacte a versão nova por cima, sem apagar a pasta de dados.

**Atualização automática (a partir da 0.9.5):** quando sai uma versão nova, o app mostra **Ver novidades** e **Atualizar**. O segundo baixa o arquivo dos Releases deste projeto, confere o SHA-256 publicado pelo GitHub, guarda uma cópia dos dados em `backups` e reabre o app atualizado. No arquivo único, o .exe anterior vai para a pasta `Versoes antigas`.

O arquivo único e a pasta portátil abrem **os mesmos dados**: se não houver dados ao lado do programa, ele procura nas duas pastas acima e depois na última pasta usada neste computador. Configurações mostra qual pasta está em uso.

Na primeira vez, o Windows pode avisar "O Windows protegeu o computador", porque o app não tem assinatura digital paga: clique em **Mais informações → Executar assim mesmo**.

**Arquivo único:** na primeira abertura, ele guarda os arquivos do programa (não os seus dados) em `%LOCALAPPDATA%\DoContratoAChave`, para abrir rápido depois. Ao trocar de versão, a cópia antiga é apagada. Se parar de usar o app, pode apagar essa pasta.

**Não abra o app em dois computadores ao mesmo tempo** com a mesma pasta de dados: ele avisa se perceber que está aberto em outro computador, ou se o arquivo mudou durante o uso.

## Para desenvolver
- `npm install` e depois `npm start` (ou dois cliques em `Abrir Do Contrato a Chave.cmd`)
- `npm test`: testes do motor de cálculo
- `npm run portatil`: gera as duas versões em `dist\`

## Versão planilha (Google Planilhas)
O arquivo [`planilha/Do-Contrato-a-Chave.xlsx`](planilha/Do-Contrato-a-Chave.xlsx) traz quase todas as funções do app numa planilha que abre direto no Google Drive, no computador e no celular:
Painel, Imóveis, Parcelas (correção automática), Previsão com gráfico, Custos, Remessas em euro, Análise e IR (lucro, TIR, CDI, IR na venda) e simulador de Financiamento SAC × Price.

1. No Google Drive: **Novo → Upload de arquivo** e escolha o .xlsx.
2. Abra o arquivo e use **Arquivo → Salvar como Planilhas Google**.
3. Em **Arquivo → Configurações**, deixe a localidade como **Brasil** (datas e R$ no formato brasileiro).
4. Se aparecer o aviso de dados externos na aba Índices, clique em **Permitir acesso**.

Os índices chegam pela fórmula `IMPORTDATA`, lendo [`indices/indices.csv`](indices/indices.csv). Esse arquivo é atualizado todo dia pela tarefa [`.github/workflows/indices.yml`](.github/workflows/indices.yml) (aba **Actions** do GitHub), que roda `scripts/gerar-indices.mjs`.
Para regerar a planilha: `python planilha/gerar_planilha.py` (e `--teste` + `python planilha/verificar.py` para conferir as fórmulas no ONLYOFFICE).

### Ligar o app à planilha
Em **Configurações → Planilha do Google**, o app envia sozinho tudo o que você edita para a sua planilha (só de ida). Ele gera um código com uma chave secreta, que você cola em **Extensões → Apps Script** e publica como **App da Web** (executar como: Eu; acesso: Qualquer pessoa). A planilha pode ficar **Restrita**. O código só alcança a planilha onde foi colado, e o endereço e a chave ficam em `planilha.json`, na pasta de dados, fora dos backups e do repositório.

Cada pessoa usa a própria planilha: baixa o modelo deste repositório, sobe no Google Drive dela e recebe do app uma chave só dela. **Não passe adiante a sua pasta de dados** (`Do Contrato a Chave - dados`): ela tem os seus imóveis e a sua chave. Para indicar o app, mande o link dos Releases.

## O que faz
- **Imóveis**: contrato, valor total, construtora, UF.
- **Parcelas**: entrada, mensais, balões, chaves, financiamento. Gera séries de uma vez (ex.: 36 mensais, 3 balões anuais). Registra o valor pago e compara com o previsto.
- **Correção automática**: CUB/m² do estado (projeto-padrão e desoneração configuráveis), INCC-DI, INCC-M, IPCA, IGP-M. Tem mês-base, defasagem do contrato e troca de índice + juros depois das chaves.
- **Previsão**: valores dos próximos meses com índice projetado (média de 12 meses ou taxa fixa), em três cenários (otimista / base / pessimista).
- **Financiamento nas chaves**: compara SAC e Price (juros, TR, seguros, CET, renda, amortização extra) e pode incluir as parcelas do banco no plano.
- **Remessas em euro**: para quem envia dinheiro do exterior, anota os euros enviados e os reais recebidos e mostra a cotação de cada envio, a média e a diferença para a cotação do mês (Banco Central). As remessas ligadas a um imóvel entram no **Resultado em euros** da análise de venda, que separa o ganho do imóvel do ganho com o câmbio.
- **Custos extras**: ITBI, escritura, registro, condomínio, IPTU etc.
- **Análise**: lucro, ROI, TIR (XIRR), comparação com o mesmo dinheiro no CDI (bruto e líquido de IR), em euro e em bitcoin, avaliações de mercado, simulação e registro de venda.
- **Imposto de Renda na venda**: estimativa com alíquotas progressivas, fator de redução por tempo e isenções (único imóvel até R$ 440 mil; reinvestimento em 180 dias).
- **Calendário e alertas**: vencimentos do mês, notificação do Windows (com o app aberto) e exportação .ics para Google Agenda/Outlook.
- **Documentos**: cópias de contratos, boletos e comprovantes, ligadas ao imóvel ou à parcela (pasta `anexos`).
- **Índices**: buscados ao abrir o app (a cada 12 h) e editáveis manualmente.
  - Banco Central, API SGS: INCC-DI 192, INCC-M 7456, IPCA 433, IGP-M 189, CDI 4391, TR 7811, juros médios do crédito imobiliário 20774.
  - Euro: Banco Central, SGS 21619 (venda). Bitcoin: API pública do Mercado Bitcoin, em reais. Só para comparação: média do mês e, no mês atual, a última cotação.
  - CBIC (cub.org.br): PDF "Evolução dos custos dos projetos-padrão". Não cobre SP, RS, MS, AL, AP e TO, que precisam de entrada manual.

## Dados
Na versão portátil, ficam ao lado do .exe. Pelo código, ficam em `%APPDATA%\Meus Imóveis\dados.json` (nome antigo do app, mantido para não perder dados). Nos dois casos há backup diário automático na pasta `backups` (guarda 30 dias). Em Configurações dá para ligar o **backup automático na nuvem** (uma pasta à sua escolha, por exemplo dentro do Google Drive) e exportar/importar backups com os documentos.

## Testes automáticos
- `SMOKE_DIR=<pasta>`: abre o app com dados temporários, navega pelas telas e salva capturas de tela
- `MEDIR_INICIO=<arquivo>`: anota quando a tela terminou de carregar e fecha o app (para medir a abertura)

## Comentários
No app, **Enviar comentário** abre uma Issue já preenchida neste repositório. Quem comenta envia com a própria conta do GitHub; o app não guarda nenhuma senha.

## Licença
Código sob licença MIT. Ícone baseado no Tabler Icons (MIT).
