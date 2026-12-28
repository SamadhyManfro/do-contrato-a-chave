# Do Contrato à Chave

App para acompanhar investimentos em imóveis na planta no Brasil, no computador (Windows) e no celular (Android), com os dois sincronizados.

## Como baixar e abrir (sem instalar)
Na página [Releases](https://github.com/SamadhyManfro/do-contrato-a-chave/releases) há duas versões. Nenhuma instala nada no computador.

| Versão | Arquivo | Abertura |
|---|---|---|
| **Pasta portátil (recomendada)** | `DoContratoAChave-<versão>-pasta-portatil.zip` | menos de 1 segundo |
| Arquivo único | `DoContratoAChave-<versão>-portatil.exe` (depois do primeiro uso, vira `Do Contrato A Chave - Portatil.exe`) | cerca de 10 segundos na primeira vez de cada versão; depois, menos de 1 segundo |

**Pasta portátil:** descompacte o .zip numa pasta (pode ser dentro do Google Drive) e abra `Do Contrato à Chave.exe`. Os dados ficam em `Do Contrato a Chave - dados`, dentro da mesma pasta. Para atualizar, descompacte a versão nova por cima, sem apagar a pasta de dados.

**Atualização automática (a partir da 0.9.5):** quando sai uma versão nova, o app mostra **Ver novidades** e **Atualizar**. O segundo baixa o arquivo dos Releases deste projeto, confere o SHA-256 publicado pelo GitHub, guarda uma cópia dos dados em `backups` e reabre o app atualizado. No arquivo único, o .exe anterior é apagado depois que a versão nova abrir.

O arquivo único e a pasta portátil abrem **os mesmos dados**: se não houver dados ao lado do programa, ele procura nas duas pastas acima e depois na última pasta usada neste computador. Configurações mostra qual pasta está em uso.

Na primeira vez, o Windows pode avisar "O Windows protegeu o computador", porque o app não tem assinatura digital paga: clique em **Mais informações → Executar assim mesmo**.

**Arquivo único:** na primeira abertura, ele guarda os arquivos do programa (não os seus dados) em `%LOCALAPPDATA%\DoContratoAChave`, para abrir rápido depois. Ao trocar de versão, a cópia antiga é apagada. Se parar de usar o app, pode apagar essa pasta.

**Não abra o app em dois computadores ao mesmo tempo** com a mesma pasta de dados: ele avisa se perceber que está aberto em outro computador, ou se o arquivo mudou durante o uso.

## No celular (Android)
Baixe `DoContratoAChave-<versão>.apk` na página [Releases](https://github.com/SamadhyManfro/do-contrato-a-chave/releases) pelo próprio celular e abra o arquivo. O app não está na Play Store, então o Android pede para permitir a instalação por essa fonte. Funciona do Android 8 em diante. Quando sai uma versão nova, o app avisa e o botão **Atualizar** baixa o arquivo dos Releases, confere o SHA-256 e abre a instalação do Android. A versão nova substitui a antiga e mantém os dados. Na primeira vez, o Android pede para permitir a instalação por este app.

- **Dar baixa** nas parcelas e ver a agenda, a previsão, o financiamento e a análise de venda.
- **Ler o código** de barras do boleto ou o QR code do Pix e copiar para o app do banco. Não precisa enquadrar: o app procura o código na imagem inteira, mesmo torto.
- **Fotografar** boletos e comprovantes, ou escolher um arquivo.
- **Avisos de vencimento** por volta das 9h, mesmo com o app fechado e sem internet. Dá para esconder o valor.
- **Bloqueio** por digital, rosto ou senha do aparelho (Configurações). A lista de apps recentes não mostra os valores (Android 13 ou mais novo).

**Ligar ao computador:** com o Google Drive já conectado no computador, abra **Configurações → Celular → Ligar um celular** e, no celular, toque em **Ligar ao computador** e aponte a câmera para o código. O código é uma senha: não o mostre nem envie a ninguém. Sem computador, o app também funciona, com os dados só no celular.

**Como a sincronização funciona:** os aparelhos leem e gravam o mesmo arquivo na pasta do Drive. O que mudou em cada um é juntado, item por item. Se os dois mudaram o mesmo campo, vale o que foi salvo por último. O celular recebe as alterações ao abrir, ao voltar para o app e ao salvar; o computador, ao abrir, ao salvar e em **Sincronizar agora**. Os documentos ficam no Drive e são baixados quando a pessoa abre.

**Ver os aparelhos:** **Aparelhos sincronizando** (Configurações, no computador e no celular) mostra o nome, a versão e a última sincronização de cada um. Um aparelho aparece depois de abrir o app na versão 0.12.0 ou mais nova. **Tirar** só limpa a lista; para cortar o acesso de um celular perdido, siga as instruções dessa janela.

O app do **iPhone** está pausado: o projeto em `mobile/ios` compila, mas nunca foi testado em um aparelho. Veja [mobile/README.md](mobile/README.md).

## Para desenvolver
- `npm install` e depois `npm start` (ou dois cliques em `Abrir Do Contrato a Chave.cmd`)
- `npm test`: testes do motor de cálculo
- `npm run portatil`: gera as duas versões em `dist\`

## Primeira abertura
O app pergunta onde guardar a cópia de segurança: uma pasta do computador (de preferência outro disco ou pen drive), o Google Drive, ou os dois. Dá para pular e escolher depois em **Configurações**, ou trazer de volta uma cópia já existente.

## O que faz
- **Imóveis**: contrato, valor total, construtora, UF.
- **Parcelas**: entrada, mensais, balões, chaves, financiamento. Gera séries de uma vez (ex.: 36 mensais, 3 balões anuais). Registra o valor pago e compara com o previsto.
- **Conferir a cobrança**: ao digitar o valor do boleto, o app compara com o valor calculado pelo índice e mostra a diferença. Se a parcela estiver atrasada, soma a multa e os juros do contrato.
- **Boleto e Pix**: o código fica guardado na parcela, para copiar. O pagamento é feito no app do banco.
- **Antecipar parcelas**: quanto se economiza pagando parcelas da construtora antes, com ou sem desconto, comparado com deixar o dinheiro no CDI.
- **Distrato**: estimativa de quanto a construtora devolveria (Lei 13.786/2018).
- **Obra e chaves**: andamento da obra com fotos, aviso quando o prazo de entrega passar e lista de vistoria com foto de cada defeito.
- **Aluguel**: contrato mensal (com reajuste por índice) ou temporada (diárias e ocupação), somado à rentabilidade.
- **Relatórios em PDF**: do imóvel, da vistoria e do Imposto de Renda.
- **Correção automática**: CUB/m² do estado (projeto-padrão e desoneração configuráveis), INCC-DI, INCC-M, IPCA, IGP-M. Tem mês-base, defasagem do contrato e troca de índice + juros depois das chaves.
- **Previsão**: valores dos próximos meses com índice projetado (média de 12 meses ou taxa fixa), em três cenários (otimista / base / pessimista).
- **Financiamento nas chaves**: compara SAC e Price (juros, TR, seguros, CET, renda, amortização extra) e pode incluir as parcelas do banco no plano.
- **Remessas**: para quem envia dinheiro do exterior, anota os euros enviados e os reais recebidos e mostra a cotação de cada envio, a média e a diferença para a cotação do mês (Banco Central). Anota também **quem enviou**, com um card por pessoa: o total e quanto foi para cada empreendimento. Uma remessa pode ser dividida entre vários. As remessas ligadas a um imóvel entram no **Resultado em euros** da análise de venda, que separa o ganho do imóvel do ganho com o câmbio.
- **Custos extras**: ITBI, escritura, registro, condomínio, IPTU etc.
- **Análise**: lucro, ROI, TIR (XIRR), comparação com o mesmo dinheiro no CDI (bruto e líquido de IR), em euro e em bitcoin, avaliações de mercado, simulação e registro de venda.
- **Imposto de Renda na venda**: estimativa com alíquotas progressivas, fator de redução por tempo e isenções (único imóvel até R$ 440 mil; reinvestimento em 180 dias). Para quem mora fora do Brasil, sem a redução e as isenções (IN SRF 208/2002).
- **Imposto de Renda por ano**: situação de cada imóvel em 31/12, texto para a declaração, aluguéis e parcelas sem comprovante. É uma ajuda para organizar os números: confirme com um contador.
- **Imóveis vendidos**: ficam numa aba própria, com o lucro de cada um e o total, e saem do menu e da lista do Painel.
- **Calendário e alertas**: vencimentos do mês, notificação do Windows (com o app aberto) e exportação .ics para Google Agenda/Outlook.
- **Documentos**: cópias de contratos, boletos e comprovantes, ligadas ao imóvel ou à parcela. Ficam com o nome original em `anexos\<nome do imóvel>`, e do mesmo jeito no backup e no Google Drive. Se o imóvel mudar de nome, a pasta acompanha.
- **Índices**: buscados ao abrir o app (a cada 12 h) e editáveis manualmente.
  - Banco Central, API SGS: INCC-DI 192, INCC-M 7456, IPCA 433, IGP-M 189, CDI 4391, TR 7811, juros médios do crédito imobiliário 20774.
  - Euro: Banco Central, SGS 21619 (venda). Bitcoin: API pública do Mercado Bitcoin, em reais. Só para comparação: média do mês e, no mês atual, a última cotação.
  - CBIC (cub.org.br): PDF "Evolução dos custos dos projetos-padrão". Não cobre SP, RS, MS, AL, AP e TO, que precisam de entrada manual.

## Dados
Na versão portátil, ficam ao lado do .exe. Pelo código, ficam em `%APPDATA%\Meus Imóveis\dados.json` (nome antigo do app, mantido para não perder dados). Nos dois casos há backup diário automático na pasta `backups` (guarda 30 dias). Em Configurações dá para ligar a cópia no **Google Drive**, a cópia em **outra pasta do computador** (atualizada a cada alteração, um arquivo por dia) e exportar/importar backups com os documentos.

### Cópia no Google Drive e privacidade
Opcional. Em **Configurações → Google Drive**, a pessoa cola o link de uma pasta do Drive dela. O app gera um código com essa pasta e uma chave secreta, que ela cola no **Apps Script** da própria conta e publica como **App da Web** (executar como: Eu; acesso: Qualquer pessoa). Depois disso, o app salva a cada alteração, com alguns segundos de espera. O app atualiza sempre o mesmo arquivo, **Dados - Do Contrato à Chave.json**. Ao abrir, o app confere se os arquivos ainda estão na pasta e salva de novo o que faltar. Um documento excluído no app também vai para a lixeira do Drive e sai da pasta de backup. As versões anteriores ficam no histórico de versões do próprio Google Drive, por cerca de 30 dias. O app também permite restaurar em outro computador. As alterações do celular são juntadas às do computador; dois computadores conectados separadamente continuam com cópias independentes.

Na mesma pasta, o app mantém a planilha **Registro - Do Contrato à Chave**, só para consulta: a aba **Resumo** traz a situação de cada imóvel, e a aba **Histórico** diz, em frases, o que mudou e quando. Se a janela for fechada antes de o envio terminar, o app pergunta se a pessoa quer aguardar.

- A pasta pode continuar **privada**. O app não pede a senha do Google e não leva nenhuma chave ou identificação do Google dentro dele.
- O Google avisa que o código não foi verificado e pede acesso ao Drive inteiro e às planilhas, porque não há permissão menor para usar uma pasta que já existe. O código ([src/main/drive.gs](src/main/drive.gs)) só lê e grava os arquivos do app na pasta escolhida.
- Os dados vão do computador para a conta da própria pessoa. O autor do app não recebe nada.
- O endereço e a chave ficam cifrados pelo Windows em `%APPDATA%\Meus Imóveis\drive.dat`, fora da pasta de dados e dos backups. **Não compartilhe o código**: quem tiver o endereço e a chave alcança as cópias.
- Documentos com mais de 35 MB ficam de fora, com aviso.
- Para continuar salvando em outro computador, repita a conexão com a mesma pasta, num projeto novo do Apps Script.
- Para cortar o acesso de vez, arquive a implantação no Apps Script ou apague o projeto.

### Computador novo ou formatado
Com o app vazio, o Painel mostra **Restaurar uma cópia** (também em **Configurações → Seus dados**). Escolha a pasta de backup, a pasta de dados de outro computador, um pen drive ou a pasta do Google Drive baixada e extraída. O app lista as cópias que encontrar e traz os dados e os documentos. O que já estava no computador fica guardado em `backups`.

## Testes automáticos
- `SMOKE_DIR=<pasta>`: abre o app com dados temporários, navega pelas telas e salva capturas de tela
- `MEDIR_INICIO=<arquivo>`: anota quando a tela terminou de carregar e fecha o app (para medir a abertura)

## Comentários
No app, **Enviar comentário** abre uma Issue já preenchida neste repositório. Quem comenta envia com a própria conta do GitHub; o app não guarda nenhuma senha.

## Licença
Código sob licença MIT. Ícone baseado no Tabler Icons (MIT). Leitor de códigos do celular: zxing-wasm (MIT) e zxing-cpp (Apache 2.0).
