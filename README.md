# ClipForge Expert AI

Editor desktop local de nível expert para unir vídeos com inteligência artificial de continuidade visual, separar cenas e cortes de câmera automaticamente, reutilizar takes de qualquer vídeo editado através do **Cofre de Cenas**, sincronizar cortes na batida da música e exportar em alta qualidade via FFmpeg.

## Versão híbrida: desktop + celular

O ClipForge oferece o editor desktop Electron e uma interface PWA para Android, iPhone e navegadores de computador. No desktop, o Electron usa FFmpeg local e uma janela nativa para escolher onde salvar o vídeo. No navegador, o PWA usa FFmpeg WebAssembly e apresenta **Salvar / Compartilhar MP4** depois de renderizar: usa o seletor de arquivos quando disponível, a folha de compartilhamento em celulares compatíveis ou o download do navegador como alternativa.

A versão PWA oferece importação local, corte simples, reordenação, controle independente da trilha e do áudio original, transições, comparação visual aproximada, estimativa de batidas e exportação MP4 no navegador. Os vídeos não são enviados para processamento remoto.

O exportador desktop verifica se o MP4 gerado é válido e decodifica o início do arquivo antes de salvá-lo. Se a codificação por GPU produzir uma saída inválida, tenta novamente com o encoder por CPU.

**Esta versão ainda não tem paridade com as IAs do aplicativo desktop.** Detecção inteligente de cenas, continuidade por fluxo óptico, leitura labial, Whisper/legendas, clipes virais, rastreamento facial, voz IA/clonagem, Cofre de Cenas, efeitos avançados e edição por texto ainda precisam de portabilidade e validação móvel. As duas análises disponíveis são heurísticas locais, não substituem esses motores de IA.

Os arquivos de mídia e o projeto ficam no armazenamento local do navegador; não são enviados a um servidor de processamento. O motor FFmpeg WebAssembly é baixado do próprio site, e a primeira exportação pode demorar e consumir bastante memória, espaço e bateria. Capacidade e codecs variam por navegador e aparelho. No Android, use **Instalar app**; no iPhone, abra no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. Para exportar no iPhone, toque em **Salvar / Compartilhar MP4** e escolha **Salvar em Arquivos** ou outro destino.

Para executar e compilar a versão móvel:

```powershell
npm.cmd install
npm.cmd run dev:mobile
npm.cmd run build:mobile
```

O workflow do GitHub Pages publica `dist/mobile` por HTTPS quando enviado para `main`.

## Requisitos do aplicativo desktop

- Windows 10 ou superior.
- Node.js e npm.
- FFmpeg e FFprobe instalados e disponíveis no `PATH`.

## Abrir

Execute `start.bat` ou use o atalho **ClipForge** na Área de Trabalho:

```powershell
npm.cmd install
npm.cmd start
```

> Não abra `src/index.html` diretamente no navegador: o acesso a arquivos, FFmpeg e ao Cofre local depende da ponte segura do Electron.

## Principais Recursos Expert AI

1. **União Perfeita IA (Motor de Visão & Continuidade)**
   - Analisa histogramas HSV de cor, grade espacial YCbCr (composição de câmera), orientação de bordas, nitidez (Laplaciano) e fluxo óptico em cada emenda entre clipes.
   - Classifica automaticamente cada junção em **Mesma cena**, **Troca de câmera (mesma cena)** ou **Cenas diferentes**.
   - Escolhe a transição ideal individualmente para cada corte (`Corte seco / Match-cut`, `Whip direcional` seguindo o pan da câmera, `Desfoque óptico / hblur`, `Dissolução orgânica`, `Fade rápido` ou `Fade preto` em saltos fortes de iluminação).
   - Remove automaticamente frames mortos, pretos ou pontas acidentais de cortes internos nas bordas dos clipes.
   - Aplica **Igualação de Cor & Luz (IA)** e **Nivelamento de Áudio** (`dynaudnorm` + micro-fades anti-clique) na exportação.

2. **Detecção Inteligente de Cenas & Cortes de Câmera (`⚡ Separar Cenas`)**
   - Usa FFmpeg `scdet` + classificador visual multi-feature para diferenciar **Mudanças de cena** de **Cortes de câmera** (e filtrar falsos positivos por movimento rápido).
   - Agrupa automaticamente takes do mesmo ambiente (`Cena A`, `Cena B`, `Cena C`…).
   - Permite aplicar os takes diretamente na timeline, salvar no Cofre ou exportar cada cena separada como um arquivo `.mp4` individual em uma pasta.

3. **Cofre de Cenas Reutilizáveis (Biblioteca Persistente de Takes)**
   - Todo take separado de qualquer vídeo (ou clipes editados ao exportar) pode ser catalogado no **Cofre de Cenas**, com miniatura JPEG, grupo de cena, tipo de movimento, iluminação e opção de materializar como `.mp4` independente.
   - Pesquise, filtre por vídeo de origem ou favoritos (`★`), pré-visualize e reutilize cenas de projetos anteriores em novas edições com 1 clique (`＋ Timeline`).

4. **Monitor de Sequência Completa & Timeline Interativa**
   - Reproduz toda a sequência continuamente com prévia das transições e música sincronizada.
   - Nós clicáveis de transição entre cada par de clipes para inspecionar o diagnóstico da IA ou personalizar qualquer corte individualmente.
   - Divisão instantânea no playhead (`✂ Dividir aqui` ou tecla `S`), **Ordenar Fluxo IA (`⇅`)**, **Sincronizar Batidas (`♪`)** e **Salvar/Abrir Projetos (`.clipforge.json`)**.

5. **Clipes Virais IA + Pontuação de Viralidade (0–100), Auto-Reframe 9:16, Legendas Animadas & Kit Social**
   - **Clipes Virais IA (`🔥 Clipes Virais IA`)**: analisa vídeos longos (podcasts, pregações, entrevistas, vlogs) e ranqueia automaticamente os melhores cortes verticais (15s / 30s / 45s / 60s) com **Pontuação de Viralidade (0–100)** explicável em 4 pilares (*Gancho*, *Ritmo*, *Emoção Vocal* e *Retenção*), sempre alinhando início/fim em pausas naturais sem cortar palavras no meio.
   - **Legendas Animadas Palavra-por-Palavra (`💬 Legendas IA & Kit Social`)**: transcrição 100% local via **Whisper IA** (`@huggingface/transformers`) ou sincronização instantânea de letra/roteiro na cadência da voz, com 5 estilos prontos (*Hormozi Impact*, *MrBeast Pop*, *Neon Cyber*, *Cinema Minimal* e *Karaokê Ouro*), prévia animada ao vivo no monitor, queima nativa via FFmpeg `libass` e exportação `.SRT`.
   - **Smart Auto-Reframe 9:16 / 4:5 / 1:1 (`📱 Auto-Reframe 9:16`)**: rastreamento facial neural (MediaPipe 478pts) com suavização temporal mantendo o falante centralizado durante toda a cena + **Guia Safe-Zone 9:16 (`📱 9:16 SAFE`)** no monitor.
   - **Auto Jump-Cut (`✂ Jump-Cut Silêncios`)**: remove pausas e silêncios mortos automaticamente para elevar retenção.
   - **Assistente de Metadados & Exportação em Lote**: gera Título Viral, Gancho (3s), Descrição e Hashtags para **YouTube Shorts, Instagram Reels e TikTok**, salvando `.mp4`, `.srt` e `-post.txt` prontos para postar.

6. **Estúdio de Voz IA, Emoções & Clonagem em 10s (Estilo Fish Audio — `🗣 Voz IA & Clonagem`)**
   - **Biblioteca com 22 Vozes Neurais Verificadas** em Português (BR e PT), Inglês (incluindo vozes multilíngues que falam português natural), Espanhol, Francês, Italiano e Japonês — 100% grátis via motor Neural Edge TTS (com fallback offline Windows SAPI e opção de conectar chave **Fish Audio S1 API**).
   - **Tags de Emoção & Pausa Inline**: insira `[animado]`, `[emocionado]`, `[sussurro]`, `[épico]`, `[sério]`, `[urgente]`, `[triste]`, `[calmo]` e `[pausa 0.7s]` no meio do texto, com prosódia e DSP acústico por segmento + masterização broadcast.
   - **Clonagem de Voz em 10s (Cofre Persistente)**: clone a partir de qualquer arquivo de áudio/vídeo ou diretamente do clipe selecionado na timeline (`🎬 Clonar do Clipe Atual`), extraindo tom fundamental (`F0 Hz`), gênero e assinatura espectral de 6 bandas via `numpy`/`scipy` + transferência de timbre no FFmpeg.
   - **Sincronia Instantânea com Vídeo e Legendas**: cada narração gera timestamps palavra-por-palavra exatos, implanta-se no vídeo com **Auto-Ducking** automático da música/som original na prévia e na exportação, e também pode ser salva em `.MP3`/`.WAV`.

7. **Estúdio de Cor Cinematográfica, Velocidade, Zoom Dinâmico & Limpeza de Áudio IA (`🎨 Cor, Speed & Áudio`)**
   - **8 Looks Cinematográficos (LUT Presets)** (*Natural*, *Cinema Teal & Orange*, *Ouro Quente*, *Vívido Reels*, *Noir P&B*, *Frio Cyberpunk*, *Filme 35mm* e *Drama Moody*) + sliders finos de Brilho, Contraste, Saturação, Temperatura, Nitidez e Vinheta com prévia em tempo real no monitor e botão **Aplicar em Todos**.
   - **Velocidade Sincronizada (0.25x–4.0x)**: slow-motion e aceleração por clipe com recálculo automático da timeline e áudio sincronizado via cadeia `atempo` no FFmpeg.
   - **Zoom Dinâmico de Retenção**: *Zoom In Suave (Ken Burns +12%)*, *Zoom Out Suave* e *Punch-In Viral* com prévia ao vivo e renderização nativa.
   - **Limpeza de Ruído IA (`🎙 Limpar Ruído`)**: redução espectral de ruído de fundo (`afftdn` + `highpass` + compressor vocal) no áudio original.

8. **Estúdio de Overlays · Banner de Gancho (Hook 3s) & Marca d'Água (`🖼 Overlays & Logo`)**
   - **Banner de Gancho (Hook 3s / Título)**: texto multi-linha configurável com 4 estilos (*Caixa Viral*, *Badge Neon*, *Faixa Cinema* e *Negrito Limpo*), janela de tempo personalizável (ou vídeo inteiro), puxar Título Viral em 1 clique e renderização nítida via `libass`.
   - **Logo / Marca d'Água PNG/JPG/WebP**: posicionamento nos 4 cantos ou centro, controle de tamanho (%) e opacidade (%) com prévia ao vivo e composição nativa via FFmpeg `overlay`.

9. **Edição por Texto IA (`📝 Editar por Texto`) & B-Roll Automático IA (`🎞 B-Roll IA`)**
   - **Edição por Texto (estilo Descript)**: clique nas palavras da transcrição (ou `Shift+Clique` em intervalos, ou `🧹 Marcar Muletas` para *"éé"*, *"tipo"*, *"né"*, *"hm"*) e clique em **✂ Aplicar Cortes no Vídeo** — o ClipForge corta os segmentos diretamente na timeline e ressincroniza todas as legendas automaticamente (com `Ctrl+Z` completo).
   - **B-Roll Automático IA (Cutaways & Picture-in-Picture)**: distribui automaticamente cenas do **Cofre de Cenas** ou vídeos externos por cima da sequência (em **Tela Cheia** ou **PiP** em qualquer canto) mantendo a fala, música e narração 100% contínuas por baixo (L-cut / J-cut), com prévia ao vivo no monitor e composição FFmpeg `overlay` temporizado.

10. **Histórico Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Y`), Duplicação (`Ctrl+D`) & Exportação Profissional Multi-Formato**
   - Histórico de 40 estados na timeline (`↶` / `↷`), duplicação rápida de clipes (`⧉ Duplicar` / `Ctrl+D`) e salvamento completo de projetos (`.clipforge.json`) preservando clipes, transições, cor, velocidade, overlays, legendas e narração IA.
   - Formatos: `Auto (Inteligente)`, `1080p Reels/Shorts/TikTok 9:16`, `1080p Feed 4:5`, `1080p 1:1`, `1080p 16:9`, `720p`, em `30 fps` ou `60 fps`.
   - Enquadramento: `Smart Reframe Facial IA`, `Preencher (Sem bordas)`, `Fundo Desfocado (Blur)` ou `Ajustar (Letterbox)`.
   - Seeking ultrarrápido por clipe no FFmpeg com `settb=AVTB` garantindo precisão em timelines que misturam cortes secos, transições `xfade`, `crop` dinâmico, overlays e legendas `libass`.

## Arquitetura (`src/`)

- `src/main.cjs`: Processo principal Electron, IPC, exportação FFmpeg multi-transição, Smart Auto-Reframe, Color Grading/Speed/Zoom, De-Noise, Overlays/Watermark, queima de legendas ASS, lote viral e gerenciamento de projetos.
- `src/effects-engine.cjs`: Motor de Color Grading (8 presets LUT + sliders), velocidade (`atempo`), Zoom Dinâmico (Ken Burns / Punch-In), FFT De-Noise vocal, Banner de Gancho ASS e posicionamento de Marca d'Água.
- `src/ai-engine.cjs`: Motor local de visão computacional, fluxo óptico, detecção de cenas/câmeras, otimização de emendas, igualação de cor, leitura labial, ordenação de fluxo e detecção de batidas.
- `src/viral-engine.cjs`: Motor de Clipes Virais IA, Pontuação de Viralidade (0–100), Auto Jump-Cut (`silencedetect`), extração PCM 16kHz para Whisper local, alinhador de texto/letra na voz e Assistente de Metadados Sociais.
- `src/captions-engine.cjs`: Gerador de legendas animadas palavra-por-palavra em formato `.ASS` (`libass`) e `.SRT` com 5 presets de criadores.
- `src/library-store.cjs`: Persistência do Cofre de Cenas, geração de miniaturas e extração de takes MP4 independentes.
- `src/preload.cjs`: Ponte IPC segura (`contextBridge`).
- `src/index.html`, `src/styles.css`, `src/renderer.js`: Interface Expert Studio, MediaPipe 478pts + Whisper local, player de sequência completa, Safe-Zone 9:16 e estúdios de Clipes Virais e Legendas.
