# App do celular

Usa as mesmas contas, telas longas e ligação com o Google Drive do computador (`../src`). Aqui ficam só as telas próprias do celular, a câmera, os avisos, o bloqueio e os projetos nativos (Capacitor).

| Arquivo | O que faz |
|---|---|
| `src/telas.js`, `src/movel.css` | Telas e visual do celular |
| `src/api.js` | `window.api` do celular: dados, documentos, índices, Drive |
| `src/calcos/` | Fazem o papel do `fs`, `path` e `crypto` do Node |
| `src/camera.js`, `src/avisos.js`, `src/bloqueio.js` | Câmera, avisos de vencimento, digital/rosto |
| `src/leitor.js`, `src/pontos.js` | Leitura de QR code e código de barras (zxing), fora da tela principal para não travar |
| `montar.mjs` | Junta tudo em `www/` |

`npm install` e `npm test` rodam em qualquer sistema. A versão é a do `package.json` da raiz.

## Android
Precisa de JDK 21 e do SDK do Android (plataforma 37).
1. `npm run android`
2. Em `android/`: `gradlew assembleRelease`. A variável `ASSINATURA_ANDROID` aponta para um arquivo `assinatura.properties` (`arquivo`, `senha`, `nome`), que fica **fora** do repositório. Sem ela, o APK sai sem assinatura.

`node montar.mjs --teste` aceita também um servidor em 127.0.0.1, para testar com um Google de mentira. Não use essa montagem em versões publicadas.

## iPhone
O projeto está em `ios/` com ícone, tela de abertura e textos de permissão (câmera, Face ID, fotos). **Pausado:** compila, mas nunca foi testado em um aparelho. Para rodar, é preciso um Mac com Xcode:
1. `npm install` e `npm run ios` (refaz os atalhos que o Windows não cria)
2. `npx cap open ios`, escolher a equipe em *Signing & Capabilities* e rodar no aparelho

Sem Mac, a ação **Conferir app do iPhone** (aba Actions do GitHub) diz se o código compila, mas não gera um app instalável. Instalar em outros aparelhos ou publicar exige a conta Apple Developer (paga por ano), e a App Store pede ainda o manifesto de privacidade.
