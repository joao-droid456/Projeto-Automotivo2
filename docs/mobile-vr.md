# Mobile VR: projeção, calibração e validação

O destino principal é o celular em um visor com duas lentes. O caminho Cardboard usa Three.js e WebGL sem exigir uma sessão WebXR imersiva. O modo celular monoscópico e o jogo tradicional continuam com a câmera e os controles existentes. WebXR permanece como caminho separado quando solicitado explicitamente.

## Diagnóstico da implementação anterior

- `StereoCamera` usava `fov`, `aspect`, `zoom` e o foco de 10 metros da câmera tradicional. Esses parâmetros descreviam a janela do jogo, não a geometria tela–lentes. A separação das câmeras já existia; não era correto tratar a ausência de uma máscara como a causa de toda duplicação.
- O shader antigo apenas escurecia dois círculos. Ele não alinhava os eixos ópticos nem corrigia a distorção das lentes. Trocar as imagens pode inverter a profundidade e não substitui calibração.
- Sprites voltados separadamente para cada câmera e uma interface grande presa à cabeça, a 1–1,2 m, favoreciam desconforto e diferenças de apresentação entre os olhos.
- O sensor interpolava desde um quaternion inicial sem aguardar dados válidos. Entrar novamente podia reutilizar estado anterior; a autorização assíncrona do iOS também precisava ser cancelável.
- A restauração aplicava coordenadas mundiais como locais se a câmera tivesse um pai transformado. No carro, Cardboard e modo celular usavam posições locais diferentes.

São causas identificadas no código. Não provam, isoladamente, a causa de toda imagem dupla observada em um headset específico. Perfil óptico incorreto, celular desalinhado e falta de separação física entre as lentes também precisam de conferência real.

## Pipeline

1. O loop atualiza a oficina uma vez. Os sensores atualizam a pose da cabeça; locomoção e direção são aplicadas separadamente.
2. `StereoRenderer.updateEyes` extrai uma pose mundial e posiciona os olhos a `±IPD/2` no eixo horizontal local. Ambos mantêm a mesma orientação; não há convergência artificial por rotação das câmeras.
3. `ViewerProfile` calcula frusta assimétricos a partir da área física da tela, centros das lentes, distância tela–lentes e limite angular. A unidade de mundo continua sendo metro. O IPD não redimensiona carros ou a oficina.
4. Cada olho é desenhado em um render target próprio. Os viewports desses targets usam pixels físicos diretamente, sem multiplicar o DPR duas vezes.
5. O compositor converte cada ponto da tela em um raio relativo ao centro da lente, aplica `r * (1 + k1*r² + k2*r⁴)` e amostra somente a textura daquele olho. Fora da abertura ou da textura, a saída é preta. Não há amostragem cruzando uma textura compartilhada entre os olhos.
6. Tone mapping e conversão para a cor de saída são aplicados na composição. Render targets usam half-float quando suportado; há fallback para unsigned byte, que pode reduzir a latitude dos realces.
7. Render target anterior, viewport, scissor, estado XR, limpeza e atualização de sombras são restaurados mesmo em caso de exceção. A segunda câmera reutiliza os mapas de sombra do mesmo quadro.

O tamanho de cada target é limitado a 1536 pixels por dimensão e aproximadamente um megapixel. MSAA de duas amostras é usado quando suportado. Os targets são liberados ao sair do visor; isso limita uso persistente de GPU, sem alterar os presets do desktop.

## Perfil e interface

O perfil inicial é **genérico**, com IPD de 64 mm e coeficientes radiais zero. Suas medidas de tela e lentes são valores de partida editáveis, não uma identificação automática do celular. O navegador não informa de forma confiável a largura física da tela. Sem modelo, medidas ou parâmetros do fabricante, não é possível afirmar calibração óptica exata.

**Ajustar óculos VR** permite informar as medidas em milímetros. O IPD define a distância entre as câmeras. O espaçamento físico das lentes e a largura da tela determinam onde cada eixo óptico aparece na tela.

**Alinhar lentes** abre automaticamente ao entrar no visor sem perfil salvo. O compositor desenha um anel com um traço vertical à esquerda e outro com traço horizontal à direita. O controle altera a largura efetiva da área iluminada no perfil usando a distância entre lentes informada. A prévia usa as mesmas coordenadas da oficina. Em uma tela de 150 mm com lentes separadas por 64 mm, assumir uma tela de 120 mm produz centros separados por 80 mm. Ajustar a largura para 150 mm reduz essa separação para 64 mm. A distância virtual entre as câmeras continua definida pelo IPD.

Com o celular deitado fora do visor, compare a distância entre os centros dos anéis com a distância entre os centros das lentes. Encaixe o celular e confira o resultado. Cada olho vê seu traço, e os dois olhos juntos devem ver uma cruz dentro de um anel. Se um olho sozinho vê os dois traços, confira a centralização do celular e a divisória entre as lentes. Salvar aplica o perfil à oficina e tenta gravá-lo no navegador. Pular ou cancelar descarta a prévia.

Faça a calibração na mesma apresentação usada nos óculos. Barras do navegador e mudanças de tela cheia alteram a área renderizada e podem exigir novo ajuste vertical, especialmente em navegadores iOS que não oferecem tela cheia para a página.

Os painéis são quads com a mesma orientação para os dois olhos, ancorados no mundo a dois metros da cabeça ao entrar ou recentralizar. Somente a pequena mira acompanha a cabeça. A ferramenta de primeira pessoa fica oculta e inativa no visor, preservando seu estado para o modo normal. Inspeções e atividades que dependem do DOM continuam abrindo fora do modo imersivo.

A caminhada em Cardboard é explícita e limitada a 1,5 m/s, sem corrida. Soltar os controles interrompe o movimento; perder foco limpa teclas retidas. O carro mantém a locomoção já existente, iniciada pelo usuário, mas usa cockpit consistente nos dois modos de sensores e não injeta tremor na câmera VR.

## Sensores e navegadores

- HTTPS e sensores de orientação são necessários. A permissão iOS é solicitada a partir do botão de entrada; negá-la não registra listeners.
- Nenhuma pose é aplicada antes de uma leitura válida. A primeira leitura estabelece o yaw relativo ao ponto de entrada; recentralizar preserva pitch e roll e não faz uma rotação animada involuntária.
- Tela cheia e bloqueio horizontal são opcionais. O bloqueio é solicitado após a entrada em tela cheia. APIs ausentes ou recusadas não impedem o modo de sensores; a interface informa quando é preciso girar o celular.
- Ao sair, a câmera recupera pai, transformação local e escala. Somente tela cheia e bloqueio de orientação adquiridos pelo próprio VR são liberados.
- O rastreamento é 3DoF. Movimentar fisicamente o celular não produz posição 6DoF, e não há previsão nativa de pose ou reprojeção equivalente ao SDK Android/iOS do Cardboard.

## Verificação

Os testes automatizados cobrem eixos ópticos, frusta espelhados, disparidade inversamente proporcional à distância, independência do FOV/zoom desktop, IPD em metros, armazenamento inválido, autorização e cancelamento iOS, primeira leitura, estado do renderizador, restauração sob pai transformado e menu ancorado no mundo. Os testes existentes da oficina, direção, inspeção e pareamento também são executados.

`npm run test:browser:vr` inclui ensaio de pixels vermelho/azul para verificar qual olho chega a cada metade da tela, máscara preta, troca de olhos, sensores simulados, pareamento e retorno ao modo normal. Esse ensaio exige um Chromium de teste com depuração na porta 9225 e Vite na porta 5175. Uma falha de conexão com esse navegador não equivale a aprovação de GPU/shader. O relatório antigo em `.browser-refactor` não valida esta nova versão.

Antes de considerar conforto e compatibilidade aprovados, é necessário testar Android/Chrome e iOS/Safari reais, permissões, ambas as orientações horizontais, nitidez, fusão da grade, objetos a diferentes distâncias, ida/volta ao jogo normal, FPS e temperatura durante uso prolongado. Sem acesso ao headset, esses resultados permanecem pendentes.

### Resultado executado em 4 de dezembro de 2026

- `npm test`: **202 testes aprovados**, zero falhas.
- `npm run lint`, `npm run format:check` e `git diff --check`: concluídos sem erros.
- `npm run build`: aprovado com o Vite **8.3.5 instalado localmente**. O manifesto solicita 8.3.8; não foi feita uma instalação limpa nesta execução.
- Servidor de produção local verificado por HTTP: HTML com revalidação, JavaScript compilado contendo os controles novos, `version.json` com `mobile-vr-optics-v2` e status do servidor retornando 200.
- `npm run test:browser:vr`: **não aprovado/não executou os ensaios de GPU**, pois a conexão com o Chromium de depuração falhou com `ECONNREFUSED 127.0.0.1:9225`. A tentativa de iniciar um navegador de teste não disponibilizou essa porta. Não foi produzida uma nova captura validada desta versão.
- Nenhum resultado de celular, headset físico, conforto, latência, FPS ou compatibilidade Android/iOS real foi declarado aprovado. As alterações não foram enviadas ao GitHub nem publicadas no Render nesta execução.

### Verificação do alinhamento ao vivo

A suíte com o ajuste interativo passou nos 203 testes, incluindo prévia, cancelamento, persistência e posição dos eixos na imagem da oficina. Build, ESLint e verificação de formatação passaram. Um ensaio separado compilou o shader do compositor em EGL/OpenGL ES com ANGLE na Intel UHD 630 e leu os pixels de uma superfície de 800 × 400. Com texturas vermelha e azul, as cores ficaram nos lados correspondentes e o centro ficou preto. Com o alvo de alinhamento ativo, o traço vertical apareceu à esquerda e o horizontal à direita nas duas larguras testadas. Com 150 mm em vez de 120 mm, os centros passaram dos pixels 187 e 613 para 229 e 571.

O teste completo do navegador continuou bloqueado pela conexão recusada na porta 9225. A fusão no headset físico e a versão publicada no Render ainda precisam de confirmação no aparelho.

## Referências primárias consultadas

- [Google Cardboard: projeção e distorção por olho](https://developers.google.com/cardboard/reference/c/group/lens-distortion) e [modelo de coordenadas ópticas do SDK](https://github.com/googlevr/cardboard/blob/master/sdk/lens_distortion.cc).
- [Google VR: conforto, leitura e estabilidade da câmera](https://developers.google.com/vr/distribute/daydream/design-requirements).
- [A-Frame: câmera e separação do rig](https://aframe.io/docs/1.7.0/components/camera.html) e [rastreamento de orientação](https://aframe.io/docs/1.7.0/components/look-controls.html).
- [YouTube: fluxo de entrada em Cardboard](https://support.google.com/youtube/answer/6239930?hl=pt-BR), como referência de uso do celular em duas lentes, sem incorporar conteúdo ou dependências do aplicativo.
- [Within](https://with.in/) e [Google Expeditions](https://blog.google/products-and-platforms/products/education/expanding-google-arts-and-culture-expeditions/), como referências de composição imersiva e exploração. Não foram usados como especificações de projeção.
