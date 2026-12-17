# Rumo

App pessoal (PWA, HTML/JS sem build). Os dados ficam só no telemóvel (IndexedDB) e funciona offline.
Este repositório é público: não tem dados pessoais. O plano entra na app pelo ficheiro `plano-inicial.json`, que não vai para o repositório.

## 1. Publicar no GitHub Pages

1. O repositório é `rumo-pwa/rumo` (organização à parte, para a app não partilhar a origem com o site pessoal).
2. Envia os ficheiros desta pasta (Add file → Upload files, ou `git push`). Não envies o `plano-inicial.json`.
3. Em Settings → Pages: Source = "Deploy from a branch", branch `main`, pasta `/ (root)`, Save.
4. A app está em `https://rumo-pwa.github.io/rumo/` (demora 1–2 minutos na primeira vez).

## 2. Ligar o Google (Polarize Rail e cópias no Drive)

Em console.cloud.google.com:

1. Cria um projeto novo, por exemplo "Rumo".
2. APIs e serviços → Biblioteca: ativa a **Google Drive API** e a **Google Picker API**.
3. Ecrã de consentimento OAuth (Google Auth Platform): tipo **Externo**, nome "Rumo", o teu email. Em Público, adiciona o teu Gmail como **utilizador de teste** (sem isto o Google dá "Erro 403: access_denied"). A app só pede o acesso `drive.file` (só vê os ficheiros que escolheres ou que ela criar), por isso não precisa de verificação da Google.
4. Credenciais → Criar credenciais → **ID de cliente OAuth** → Aplicação Web.
   Em "Origens JavaScript autorizadas" põe `https://rumo-pwa.github.io` (sem `/rumo` e sem barra no fim). Não é preciso "URI de redirecionamento". Copia o **Client ID**.
5. Credenciais → Criar credenciais → **Chave de API**. Restringe-a: Referenciadores HTTP = `https://rumo-pwa.github.io/*`; APIs = Google Picker API.
6. No painel do projeto, copia o **número do projeto** (Project number).
7. Abre o `config.js`, cola os três valores e publica outra vez. Estes valores não são segredos (não há client_secret); ficam protegidos pelas restrições ao teu domínio.

Na app: Poker → "Escolher o Polarize Rail" → escolhe o `Polarize Rail.xlsx`. A app só o lê.
As cópias semanais vão para a pasta "Rumo — cópias" no teu Drive (ficam as 8 mais recentes).

## 3. Instalar no telemóvel

1. No Android, abre o endereço da app no Chrome.
2. Menu ⋮ → **Instalar app** (ou "Adicionar ao ecrã principal").
3. Abre a app pelo ícone. Primeira vez: "Importar ficheiro…" e escolhe o `plano-inicial.json` (manda-o para o telemóvel por email ou Drive).
4. Em Dados confirma que "Armazenamento persistente" diz **sim**.

## Atualizar a app

Muda o número em `version.js` e publica. No telemóvel aparece "Nova versão disponível" → Atualizar.
Os dados nunca são apagados por uma atualização; antes de mudar o formato dos dados, a app faz uma cópia local.

## Testes

```
npm install
npm test                      # lógica, base de dados, níveis, bonecos, leitor do Rail
pip install playwright && playwright install chromium
python3 tests/e2e.py          # no Chrome (com o Google simulado)
```
