# LIVE SHOW by Viver de Som

Aplicativo web/PWA para conduzir shows ao vivo: botoeira de setlist, player de áudio, metrônomo, atalhos de teclado, timer de show e monitor externo sincronizado.

O projeto não usa build, framework ou backend. Tudo roda no navegador e os dados ficam salvos localmente.

## Como Rodar

Use o `Makefile`:

```bash
make run
```

Depois acesse:

```text
http://127.0.0.1:8080
```

Se a porta `8080` estiver ocupada:

```bash
PORT=9000 make run
```

Ou abra com um servidor estático local direto:

```bash
python3 -m http.server 8080
```

Para testar o monitor, abra também:

```text
http://127.0.0.1:8080/monitor.html
```

Abrir o `index.html` direto no navegador pode funcionar para partes simples, mas PWA, service worker e alguns recursos de armazenamento são mais confiáveis via `localhost`.

## Estrutura

```text
.
|-- index.html              # Estrutura da tela principal do player
|-- monitor.html            # Estrutura do monitor externo
|-- assets/
|   |-- css/
|   |   |-- app.css         # Estilos do player
|   |   `-- monitor.css     # Estilos do monitor
|   `-- js/
|       |-- app.js          # Estado, player, setlists, PWA e comunicação
|       `-- monitor.js      # Renderização e comandos do monitor
|-- manifest.json           # Manifesto PWA
|-- Makefile                # Comandos de desenvolvimento local
|-- sw.js                   # Cache offline do app
|-- icon.svg                # Ícone do PWA
`-- legacy/
    `-- V1.html             # Snapshot legado da primeira versão
```

## Responsabilidades

- `index.html` e `monitor.html`: apenas marcação e pontos de interação da interface.
- `assets/css`: aparência visual separada por tela.
- `assets/js/app.js`: lógica do player principal, IndexedDB, atalhos, metrônomo, timer do show e envio de dados para o monitor.
- `assets/js/monitor.js`: recebimento dos dados do player, renderização de textos/slides/timers e comandos de tela cheia.
- `sw.js`: lista de arquivos cacheados para uso offline.

## Dados Locais

O app não envia dados para servidor.

- Áudios e setlists ficam no IndexedDB `BotoeiraDB`.
- Preferências, atalhos, idioma, logs e configurações rápidas ficam em `localStorage`.
- A comunicação entre player e monitor usa `BroadcastChannel`.

## Desenvolvimento

- Ao adicionar um novo arquivo estático necessário offline, inclua ele em `APP_SHELL` no `sw.js` e atualize o `CACHE_NAME`.
- Use `make check` para validar a sintaxe dos scripts principais.
- Funções chamadas por `onclick`/`onchange` no HTML precisam continuar globais.
- Evite colocar CSS/JS novo inline nos HTMLs; use `assets/css` e `assets/js`.
- Depois de mexer no PWA, teste em aba anônima ou limpe o service worker/cache do navegador.

## Checklist Rápido

- Carregar `index.html` pelo servidor local.
- Criar uma setlist e adicionar música, metrônomo e texto.
- Abrir `monitor.html` em outra aba e confirmar sincronização.
- Testar play, pause, stop, atalhos e timer do show.
- Recarregar a página e confirmar que os dados locais continuam salvos.
